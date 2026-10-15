/**
 * Usage metering: the queue's costing per unit (tokens, seconds, characters), its in-memory grouping into the daily
 * rollup and the upsert statement, the debug log's modes and sampling, the conversation meter's speech rows and its own
 * costing, and the LLM stream watcher's step and token report. No database, no network: the queue's writer and price
 * seams replace both.
 */
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import type { llm } from "@livekit/agents";
import { watchUsage, type LlmCallUsage } from "../llm/qwen-llm";
import type { VoiceConversationSnapshot } from "@/lib/usage/conversations";
import type { ModelCall, UsageWrite } from "@/lib/usage/queue";

// The queue and the meter import the database client, which reads DATABASE_URL when loaded; nothing here connects
// (the writer and price seams replace the database), so any URL will do. Loaded after it is set.
process.env.DATABASE_URL ??= "postgres://unused@127.0.0.1:1/unused";
const queue = await import("@/lib/usage/queue");
const { callLogSettings, costRow, dailyUpsert, flushUsage, keepsCall, logModelCall, planWrite, sampleSlot, setUsagePrices, setUsageWriter } = queue;
const { db } = await import("@/lib/db/client");
const { withUsageContext } = await import("@/lib/usage/context");
const { bucketOf } = await import("@/lib/usage/conversations");
const { ConversationMeter, conversationId } = await import("../usage/meter");

const ENV = ["USAGE_CALL_LOG", "USAGE_CALL_LOG_SAMPLE", "USAGE_CALL_LOG_DAYS"] as const;
const savedEnv = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));

// No test reaches the database: a price list and a writer that drops everything unless a test captures it.
beforeEach(() => {
  setUsagePrices(PRICES);
  setUsageWriter(async () => {});
});

afterEach(async () => {
  // Drain anything a test left buffered so no later flush (or another test's writer) sees it.
  setUsageWriter(async () => {});
  await flushUsage();
  setUsageWriter(null);
  setUsagePrices(null);
  for (const k of ENV) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);

/** Captures what each flush would write. */
function capture() {
  const writes: UsageWrite[] = [];
  setUsageWriter(async (w) => void writes.push(w));
  return {
    writes,
    daily: () => writes.flatMap((w) => w.daily),
    log: () => writes.flatMap((w) => w.log),
    totals: () => writes.flatMap((w) => w.totals),
  };
}

const PRICES = {
  "qwen3-asr-flash-realtime": { input: 90, output: 0, currency: "USD" },
  "qwen3-tts-flash-realtime": { input: 10, output: 0, currency: "USD" },
  "qwen3.8-flash": { input: 0.15, output: 0.47, currency: "USD" },
  "jev-1": { input: 0.042, output: 0, currency: "USD" },
};

test("costRow: tokens at input and output prices, seconds and characters at the input price", () => {
  const flash = { input: 0.15, output: 0.47, currency: "USD" };
  const t = costRow({ unit: "tokens", inputTokens: 1_000, outputTokens: 500, quantity: 99 }, flash);
  close(t.inputCost, 0.00015);
  close(t.outputCost, 0.000235);
  const asr = costRow({ unit: "seconds", quantity: 12.5, inputTokens: 7 }, { input: 90, output: 0, currency: "USD" });
  close(asr.inputCost, 0.001125);
  assert.equal(asr.outputCost, 0);
  const tts = costRow({ unit: "chars", quantity: 400 }, { input: 10, output: 5, currency: "USD" });
  close(tts.inputCost, 0.004);
  assert.equal(tts.outputCost, 0, "characters never use the output price");
  // Old rows (no unit) are tokens.
  close(costRow({ inputTokens: 1e6 }, { input: 0.042, output: 0, currency: "USD" }).inputCost, 0.042);
});

test("queue: a batch is grouped into one rollup row per (day, user, flow, step, model, unit), costed at flush", async () => {
  process.env.USAGE_CALL_LOG = "off";
  const w = capture();
  setUsagePrices(PRICES);
  const context = { requestId: conversationId("room:job"), userId: "u1", tenantId: "00000000-0000-4000-8000-000000000001", flow: "ingest" as const };
  logModelCall({ model: "qwen3-asr-flash-realtime", step: "asr", unit: "seconds", quantity: 60, durationMs: 60_000, context });
  logModelCall({ model: "qwen3-asr-flash-realtime", step: "asr", unit: "seconds", quantity: 1.5, durationMs: 60_000, context });
  logModelCall({ model: "qwen3-tts-flash-realtime", step: "tts", unit: "chars", quantity: 1_234, durationMs: 60_000, context });
  logModelCall({ model: "qwen3.8-flash", step: "llm.answer", inputTokens: 2_000, outputTokens: 100, quantity: 5, durationMs: 800, context });
  logModelCall({ model: "qwen3.8-flash", step: "llm.answer", inputTokens: 1_000, outputTokens: 50, durationMs: 800, context, error: new Error("boom") });
  logModelCall({ model: "qwen3.8-flash", step: "llm.answer", inputTokens: 10, durationMs: 1, context: { ...context, userId: "u2" } });
  logModelCall({ model: "qwen3.8-flash", step: "chat", inputTokens: 10, durationMs: 1 }); // no context: no user, flow "other"
  logModelCall({ model: "unpriced", step: "tts", unit: "chars", quantity: -3, durationMs: 1, context });
  await flushUsage();

  const daily = w.daily();
  assert.equal(daily.length, 6, "eight calls, six keys");
  const row = (step: string, userId: string | null, model?: string) => daily.find((d) => d.step === step && d.userId === userId && (!model || d.model === model))!;
  const asr = row("asr", "u1");
  assert.deepEqual([asr.calls, asr.quantity, asr.unit, asr.flow, asr.inputTokens, asr.tenantId], [2, 61.5, "seconds", "ingest", 0, context.tenantId]);
  close(Number(asr.cost), 0.005535);
  close(Number(row("tts", "u1", "qwen3-tts-flash-realtime").cost), 0.01234);
  const answer = row("llm.answer", "u1");
  assert.deepEqual([answer.calls, answer.errors, answer.inputTokens, answer.outputTokens, answer.quantity], [2, 1, 3_000, 150, 0], "a tokens row keeps quantity 0");
  close(Number(answer.cost), (3_000 * 0.15 + 150 * 0.47) / 1e6);
  assert.equal(row("llm.answer", "u2").calls, 1, "another user is another row");
  const anon = row("chat", null);
  assert.deepEqual([anon.flow, anon.calls], ["other", 1], "calls outside any request share the no-user row");
  const bad = row("tts", "u1", "unpriced");
  assert.deepEqual([bad.quantity, Number(bad.cost)], [0, 0], "negative quantities clamp; an unpriced model costs nothing");
  assert.ok(daily.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.day)));
  const keys = daily.map((d) => JSON.stringify([d.day, d.userId, d.flow, d.step, d.model, d.unit]));
  assert.deepEqual(keys, [...keys].sort(), "sorted by key, so concurrent upserts lock rows in one order");

  const flash = w.totals().find((t) => t.model === "qwen3.8-flash")!;
  assert.deepEqual([flash.calls, flash.inputTokens, flash.outputTokens], [4, 3_020, 150], "model_usage totals as before");
  assert.equal(w.log().length, 0, "USAGE_CALL_LOG=off: no per-call rows");
});

test("planWrite: the day is the Kuala Lumpur calendar day of the call", () => {
  const base = { requestId: "r", userId: "u", flow: "ingest" as const, step: "s", model: "m", unit: "tokens" as const, inputTokens: 1 };
  const plan = planWrite(
    [
      { keep: false, log: { ...base, at: new Date("2026-10-05T15:59:59Z") } }, // 23:59:59 in KL
      { keep: false, log: { ...base, at: new Date("2026-10-05T16:00:00Z") } }, // 00:00 the next KL day
      { keep: true, log: { ...base, at: new Date("2026-10-06T03:00:00Z") } },
    ],
    new Map([["m", { input: 1, output: 0, currency: "USD" }]]),
  );
  assert.deepEqual(
    plan.daily.map((d) => [d.day, d.calls]),
    [
      ["2026-10-05", 1],
      ["2026-10-06", 2],
    ],
  );
  assert.equal(plan.log.length, 1, "only kept calls become log rows");
  close(Number(plan.log[0].inputCost), 1e-6);
});

test("dailyUpsert: one INSERT ... ON CONFLICT on the rollup key, adding every counter", () => {
  const q = dailyUpsert(db, [
    { day: "2026-10-06", userId: null, flow: "ingest", step: "asr", model: "m", unit: "seconds", calls: 2, errors: 0, inputTokens: 0, outputTokens: 0, quantity: 3, cost: 0.1, currency: "USD" },
    { day: "2026-10-06", userId: "u1", flow: "ingest", step: "asr", model: "m", unit: "seconds", calls: 1, errors: 1, inputTokens: 0, outputTokens: 0, quantity: 1, cost: 0.01, currency: "USD" },
  ]).toSQL();
  assert.equal(q.sql.match(/insert into/g)?.length, 1, "one statement for the batch");
  assert.match(q.sql, /^insert into "ai_usage_daily" .* values \(.*\), \(.*\) on conflict \("day","user_id","flow","step","model","unit"\) do update set /);
  for (const col of ["calls", "errors", "input_tokens", "output_tokens", "quantity", "cost"]) {
    assert.ok(q.sql.includes(`"${col}" = "ai_usage_daily"."${col}" + excluded.${col}`), `${col} is incremented`);
  }
  assert.ok(q.sql.includes(`"tenant_id" = coalesce(excluded.tenant_id, "ai_usage_daily"."tenant_id")`));
});

test("debug log settings: defaults, parsing and clamping", () => {
  for (const k of ENV) delete process.env[k];
  assert.deepEqual(callLogSettings(), { mode: "sample", sampleRate: 0.02, days: 14 });
  Object.assign(process.env, { USAGE_CALL_LOG: " ALL ", USAGE_CALL_LOG_SAMPLE: "7", USAGE_CALL_LOG_DAYS: "3.9" });
  assert.deepEqual(callLogSettings(), { mode: "all", sampleRate: 1, days: 3 });
  Object.assign(process.env, { USAGE_CALL_LOG: "verbose", USAGE_CALL_LOG_SAMPLE: "x", USAGE_CALL_LOG_DAYS: "0" });
  assert.deepEqual(callLogSettings(), { mode: "sample", sampleRate: 0.02, days: 14 }, "unknown values fall back to the defaults");
});

test("debug log modes: off, errors, sample (errors + whole sampled requests), all", () => {
  const s = (mode: "off" | "errors" | "sample" | "all", sampleRate = 0.02) => ({ mode, sampleRate, days: 14 });
  assert.equal(keepsCall(s("off"), "r", true), false);
  assert.equal(keepsCall(s("errors"), "r", true), true);
  assert.equal(keepsCall(s("errors"), "r", false), false);
  assert.equal(keepsCall(s("all"), "r", false), true);
  assert.equal(keepsCall(s("sample", 0), "r", true), true, "sample keeps every error");
  assert.equal(keepsCall(s("sample", 0), "r", false), false);
  assert.equal(keepsCall(s("sample", 1), "r", false), true);
  // Sampling is by request: the same id always gets the same answer, and about the rate of ids are kept.
  assert.equal(sampleSlot("abc"), sampleSlot("abc"));
  const ids = Array.from({ length: 20_000 }, () => crypto.randomUUID());
  const kept = ids.filter((id) => keepsCall(s("sample", 0.02), id, false)).length / ids.length;
  assert.ok(kept > 0.015 && kept < 0.025, `sampled ${kept}`);
});

test("queue: only kept calls are logged, and only their payload is built", async () => {
  const w = capture();
  let built = 0;
  const payload = () => (built++, { prompt: "hi" });
  const call = (requestId: string, error?: unknown) =>
    logModelCall({ model: "m", durationMs: 1, payload, error, context: { requestId, userId: null, tenantId: null, flow: "build_chat" } });

  process.env.USAGE_CALL_LOG = "errors";
  call("00000000-0000-4000-8000-00000000000a");
  call("00000000-0000-4000-8000-00000000000b", new Error("bad"));
  await flushUsage();
  assert.deepEqual(
    w.log().map((r) => [r.status, r.payload]),
    [["error", { prompt: "hi" }]],
  );
  assert.equal(built, 1, "the ok call's payload was never built");

  process.env.USAGE_CALL_LOG = "sample";
  process.env.USAGE_CALL_LOG_SAMPLE = "0";
  call("00000000-0000-4000-8000-00000000000c");
  process.env.USAGE_CALL_LOG_SAMPLE = "1";
  call("00000000-0000-4000-8000-00000000000d");
  process.env.USAGE_CALL_LOG = "off";
  call("00000000-0000-4000-8000-00000000000e", new Error("bad"));
  await flushUsage();
  assert.deepEqual(
    w.log().map((r) => r.requestId.slice(-1)),
    ["b", "d"],
  );
  assert.equal(w.daily().reduce((n, d) => n + (d.calls ?? 0), 0), 5, "the rollup counts every call whatever the log keeps");
});

/** A meter whose calls go through the real queue (so its observer sees them) and whose flush and save are fakes. */
function fakeMeter() {
  const calls: ModelCall[] = [];
  const saved: VoiceConversationSnapshot[] = [];
  let now = 1_000_000;
  const stt = { model: "qwen3-asr-flash-realtime", audioUsage: { receivedSec: 0, sentSec: 0 } };
  const tts = { model: "qwen3-tts-flash-realtime", provider: "dashscope", total: { chars: 0, cachedChars: 0, prewarmChars: 0, audioMs: 0 } };
  let flushed = 0;
  const meter = new ConversationMeter({
    sessionId: "room-1:job-1",
    room: "room-1",
    userId: "u1",
    tenantId: "00000000-0000-4000-8000-000000000001",
    stt,
    tts,
    ttsProvider: "qwen",
    log: (c) => {
      calls.push(c);
      logModelCall(c);
    },
    flush: async () => void flushed++,
    save: async (s) => void saved.push(s),
    now: () => now,
  });
  return { meter, calls, saved, stt, tts, advance: (ms: number) => (now += ms), flushed: () => flushed };
}

test("meter: one deterministic conversation id per session, every call under it", () => {
  const { meter } = fakeMeter();
  assert.equal(meter.id, conversationId("room-1:job-1"));
  assert.match(meter.id, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.deepEqual(meter.contextFor("decide"), { requestId: meter.id, userId: "u1", tenantId: "00000000-0000-4000-8000-000000000001", flow: "ingest", step: "decide" });
});

test("meter: speech is logged as deltas, only when something changed", async () => {
  const { meter, calls, saved, stt, tts, advance, flushed } = fakeMeter();
  stt.audioUsage = { receivedSec: 60, sentSec: 7.5 };
  tts.total = { chars: 40, cachedChars: 6, prewarmChars: 30, audioMs: 4_200 };
  meter.turn();
  advance(60_000);
  await meter.checkpoint();
  assert.equal(calls.length, 2);
  const [asr, speech] = calls;
  assert.deepEqual([asr.step, asr.unit, asr.quantity, asr.context?.requestId], ["asr", "seconds", 7.5, meter.id]);
  assert.deepEqual(asr.payload, { secondsSent: 7.5, secondsHeard: 60, windowMs: 60_000 });
  assert.equal(asr.durationMs, null, "a billing checkpoint is not a latency");
  assert.deepEqual([speech.step, speech.unit, speech.quantity, speech.model], ["tts", "chars", 70, "qwen3-tts-flash-realtime"]);
  assert.deepEqual(speech.payload, { provider: "qwen", billedChars: 70, cachedChars: 6, audioMs: 4200, windowMs: 60_000 });
  assert.equal(speech.durationMs, null);
  assert.equal(flushed(), 1, "the queue is flushed before the summary is written");
  assert.equal(saved.length, 1);
  assert.equal(saved[0].endedAt, null);
  assert.deepEqual([saved[0].turns, saved[0].durationMs, saved[0].asrSecondsHeard, saved[0].ttsCachedChars], [1, 60_000, 60, 6]);

  // Nothing new: no rows, still a summary.
  advance(60_000);
  await meter.checkpoint();
  assert.equal(calls.length, 2);
  stt.audioUsage = { receivedSec: 120, sentSec: 9 };
  advance(30_000);
  await meter.close();
  assert.equal(calls.length, 3);
  assert.equal(calls[2].quantity, 1.5);
  const last = saved.at(-1)!;
  assert.ok(last.endedAt instanceof Date, "the final summary has an end");
  assert.equal(last.durationMs, 150_000);
  await meter.close();
  assert.equal(saved.length, 3, "close runs once");
});

test("meter: the browser voice logs characters spoken at no charge", async () => {
  const calls: ModelCall[] = [];
  const meter = new ConversationMeter({
    sessionId: "s",
    room: null,
    userId: "u1",
    tenantId: "00000000-0000-4000-8000-000000000001",
    stt: null,
    tts: null,
    ttsProvider: "browser",
    log: (c) => void calls.push(c),
    flush: async () => {},
    save: async () => {},
    now: () => 1_000_000, // a fixed clock: windowMs is exactly 0, however slow the runner
  });
  meter.spoken("Ready.");
  meter.spoken("Saved 40 to Expenses.");
  meter.meterSpeech();
  assert.equal(calls.length, 1);
  assert.deepEqual([calls[0].model, calls[0].unit, calls[0].quantity], ["browser-tts", "chars", 0]);
  assert.deepEqual(calls[0].payload, { provider: "browser", spokenChars: 27, windowMs: 0 });
  assert.equal(calls[0].durationMs, null);
});

test("meter: LLM usage rows keep their step and flag estimates", () => {
  const { meter, calls } = fakeMeter();
  meter.llm({ step: "llm.tool", model: "qwen3.8-flash", inputTokens: 900, outputTokens: 40, durationMs: 700, estimated: false });
  meter.llm({ step: "llm.preemptive", model: "qwen3.8-flash", inputTokens: 300, outputTokens: 0, durationMs: 90, estimated: true });
  assert.deepEqual(
    calls.map((c) => [c.step, c.inputTokens, c.unit ?? "tokens", c.context?.requestId]),
    [
      ["llm.tool", 900, "tokens", meter.id],
      ["llm.preemptive", 300, "tokens", meter.id],
    ],
  );
  assert.deepEqual(calls[1].payload, { estimated: true, note: "closed before the provider's usage chunk; input estimated from the chat context" });
});

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);

test("bucketOf: speech by unit, Jev by step or model, LLM by flow, anything else other", () => {
  const b = (unit: "tokens" | "seconds" | "chars", step: string, model: string, flow: "build_chat" | "build_app" | "design_view" | "ingest" | "other") => bucketOf({ unit, step, model, flow });
  assert.equal(b("seconds", "asr", "x", "ingest"), "asr");
  assert.equal(b("chars", "tts", "x", "ingest"), "tts");
  assert.equal(b("tokens", "decide", "x", "ingest"), "jev");
  assert.equal(b("tokens", "extract", "typesafe-1", "ingest"), "jev");
  assert.equal(b("tokens", "llm.answer", "qwen3.8-flash", "ingest"), "llmIngest");
  assert.equal(b("tokens", "blueprint", "qwen3.8-max", "build_app"), "llmBuild");
  assert.equal(b("tokens", "view", "qwen3.8-max", "design_view"), "llmBuild");
  assert.equal(b("tokens", "chat", "qwen3.8-flash", "other"), "other");
});

test("meter: costs its own conversation from the queue's prices, Jev included, into lines and a breakdown", async () => {
  setUsagePrices(PRICES);
  const w = capture();
  const { meter, saved, stt, tts, advance } = fakeMeter();
  stt.audioUsage = { receivedSec: 30, sentSec: 10 };
  tts.total = { chars: 100, cachedChars: 4, prewarmChars: 0, audioMs: 1_000 };
  meter.llm({ step: "llm.answer", model: "qwen3.8-flash", inputTokens: 1_000, outputTokens: 100, durationMs: 1, estimated: false });
  meter.llm({ step: "llm.answer", model: "qwen3.8-flash", inputTokens: 1_000, outputTokens: 100, durationMs: 1, estimated: false });
  // askJev logs itself from currentUsage(), inside the meter's context.
  withUsageContext(meter.contextFor("decide"), () => logModelCall({ model: "jev-1", inputTokens: 500, durationMs: 1 }));
  // Another request's call is not this conversation's.
  logModelCall({ model: "qwen3.8-flash", inputTokens: 9_999, durationMs: 1 });
  advance(1_000);
  await meter.checkpoint();

  const s = saved.at(-1)!;
  near(s.breakdown.asr, 0.0009);
  near(s.breakdown.tts, 0.001);
  near(s.breakdown.llmIngest, 2 * (1_000 * 0.15 + 100 * 0.47) / 1e6);
  near(s.breakdown.jev, 0.000021);
  assert.deepEqual([s.breakdown.llmBuild, s.breakdown.other], [0, 0]);
  near(s.costUsd, 0.0009 + 0.001 + 0.000394 + 0.000021);
  assert.deepEqual([s.asrSecondsSent, s.ttsChars, s.llmInputTokens, s.llmOutputTokens, s.jevInputTokens, s.ttsCachedChars], [10, 100, 2_000, 200, 500, 4]);
  assert.deepEqual(
    s.lines.map((l) => [l.step, l.model, l.unit, l.calls, l.inputTokens, l.outputTokens, l.quantity]),
    [
      ["tts", "qwen3-tts-flash-realtime", "chars", 1, 0, 0, 100],
      ["asr", "qwen3-asr-flash-realtime", "seconds", 1, 0, 0, 10],
      ["llm.answer", "qwen3.8-flash", "tokens", 2, 2_000, 200, 0],
      ["decide", "jev-1", "tokens", 1, 500, 0, 0],
    ],
    "one line per (step, model, unit), most expensive first",
  );

  // The same calls reach the daily rollup under the conversation's user and flow, at the same cost.
  await flushUsage();
  const mine = w.daily().filter((d) => d.userId === "u1");
  assert.deepEqual(mine.map((d) => [d.step, d.calls]).sort(), [["asr", 1], ["decide", 1], ["llm.answer", 2], ["tts", 1]]);
  near(mine.reduce((n, d) => n + Number(d.cost), 0), s.costUsd);

  // Each call is costed once, at the price of the checkpoint after it: a later price change does not reprice it.
  setUsagePrices({ ...PRICES, "qwen3.8-flash": { input: 100, output: 100, currency: "USD" } });
  advance(1_000);
  await meter.checkpoint();
  near(saved.at(-1)!.costUsd, s.costUsd);

  // Once closed it stops listening: a late call under its id changes nothing.
  await meter.close();
  const final = saved.at(-1)!;
  withUsageContext(meter.contextFor("decide"), () => logModelCall({ model: "jev-1", inputTokens: 1e6, durationMs: 1 }));
  assert.equal(meter.totals().jevInputTokens, final.jevInputTokens);
});

test("meter: a price lookup that fails leaves the calls for the next checkpoint", async () => {
  let fail = true;
  const saved: VoiceConversationSnapshot[] = [];
  const meter = new ConversationMeter({
    sessionId: "price-outage",
    room: null,
    userId: "u1",
    tenantId: "00000000-0000-4000-8000-000000000001",
    stt: null,
    tts: null,
    ttsProvider: "browser",
    flush: async () => {},
    save: async (s) => void saved.push(s),
    cost: async (c) => {
      if (fail) throw new Error("database down");
      return (c.inputTokens ?? 0) / 1e6;
    },
  });
  setUsageWriter(async () => {});
  meter.llm({ step: "llm.answer", model: "m", inputTokens: 3_000, outputTokens: 0, durationMs: 1, estimated: false });
  await meter.checkpoint();
  assert.equal(saved.at(-1)!.costUsd, 0);
  assert.equal(saved.at(-1)!.llmInputTokens, 3_000, "usage is counted even before it is priced");
  fail = false;
  await meter.checkpoint();
  near(saved.at(-1)!.costUsd, 0.003);
  await meter.close();
});

/** A minimal stand-in for an LLMStream: the two methods the framework calls, and the chat context. */
function fakeStream(chunks: llm.ChatChunk[]) {
  let i = 0;
  let closed = false;
  const stream = {
    next: async (): Promise<IteratorResult<llm.ChatChunk>> => (closed || i >= chunks.length ? { done: true, value: undefined } : { done: false, value: chunks[i++] }),
    close: () => void (closed = true),
  };
  return stream as unknown as llm.LLMStream;
}

const ctx = { toJSON: () => ({ items: [{ role: "user", content: ["x".repeat(400)] }] }) } as unknown as llm.ChatContext;

test("LLM watcher: a finished stream reports the provider's tokens once", async () => {
  const reports: LlmCallUsage[] = [];
  const s = fakeStream([
    { id: "a", delta: { role: "assistant", content: "Forty ringgit." } },
    { id: "a", usage: { promptTokens: 812, completionTokens: 6, promptCachedTokens: 0, totalTokens: 818 } },
  ]);
  watchUsage(s, "qwen3.8-flash", ctx, (u) => reports.push(u));
  for (let r = await s.next(); !r.done; r = await s.next());
  s.close();
  assert.equal(reports.length, 1);
  assert.deepEqual([reports[0].step, reports[0].inputTokens, reports[0].outputTokens, reports[0].estimated], ["llm.answer", 812, 6, false]);
});

test("LLM watcher: a tool call is llm.tool; a stream closed early is llm.preemptive with an estimate", async () => {
  const reports: LlmCallUsage[] = [];
  const tool = fakeStream([
    { id: "b", delta: { role: "assistant", toolCalls: [{ type: "function_call", callId: "1", name: "query", args: "{}" } as unknown as llm.FunctionCall] } },
    { id: "b", usage: { promptTokens: 1000, completionTokens: 20, promptCachedTokens: 0, totalTokens: 1020 } },
  ]);
  watchUsage(tool, "m", ctx, (u) => reports.push(u));
  for (let r = await tool.next(); !r.done; r = await tool.next());
  const early = fakeStream([{ id: "c", delta: { role: "assistant", content: "Let me" } }]);
  watchUsage(early, "m", ctx, (u) => reports.push(u));
  await early.next();
  early.close();
  early.close();
  assert.deepEqual(
    reports.map((r) => [r.step, r.inputTokens, r.outputTokens, r.estimated]),
    [
      ["llm.tool", 1000, 20, false],
      ["llm.preemptive", Math.ceil(JSON.stringify(ctx.toJSON()).length / 4), 2, true],
    ],
  );
});
