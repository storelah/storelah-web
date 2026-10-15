/**
 * Latency metering: the fixed histogram and its percentile estimate, the rollup's latency columns and their upserts,
 * request / stage timing samples (latency_daily), and the voice meter's turn, ASR, TTS and LLM timings. No database,
 * no network: the queue's writer and price seams replace both.
 */
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { llm } from "@livekit/agents";
import type { TurnLog } from "../contracts";
import { watchUsage, type LlmCallUsage } from "../llm/qwen-llm";
import { TurnLogger } from "../observability/turn-log";
import { TtsUsage } from "../speech/phrase-cache";
import type { VoiceConversationSnapshot } from "@/lib/usage/conversations";
import { ackKind, addHist, addSample, bucketIndex, emptyAcc, emptyHist, HIST_SIZE, histOf, LATENCY_BOUNDS, percentile, statsOf } from "@/lib/usage/latency";
import type { UsageWrite } from "@/lib/usage/queue";

process.env.DATABASE_URL ??= "postgres://unused@127.0.0.1:1/unused";
const { dailyUpsert, flushUsage, latencyUpsert, logModelCall, planLatency, planWrite, recordRequest, recordStep, setUsagePrices, setUsageWriter, timeRequest } = await import("@/lib/usage/queue");
const { db } = await import("@/lib/db/client");
const { withUsageRequest } = await import("@/lib/usage/context");
const { figuresOf } = await import("@/lib/usage/costs");
const { ConversationMeter } = await import("../usage/meter");

beforeEach(() => {
  setUsagePrices({});
  setUsageWriter(async () => {});
});

afterEach(async () => {
  setUsageWriter(async () => {});
  await flushUsage();
  setUsageWriter(null);
  setUsagePrices(null);
});

function capture() {
  const writes: UsageWrite[] = [];
  setUsageWriter(async (w) => void writes.push(w));
  return { daily: () => writes.flatMap((w) => w.daily), latency: () => writes.flatMap((w) => w.latency), log: () => writes.flatMap((w) => w.log) };
}

const histWith = (pairs: [number, number][]) => {
  const h = emptyHist();
  for (const [i, c] of pairs) h[i] = c;
  return h;
};

test("buckets: inclusive upper bounds, the last bucket open, junk in the first", () => {
  assert.equal(HIST_SIZE, 12);
  assert.deepEqual([...LATENCY_BOUNDS], [100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000]);
  assert.deepEqual(
    [0, 100, 101, 200, 300, 499, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000, 10001, 60_000].map(bucketIndex),
    [0, 0, 1, 1, 2, 3, 3, 4, 5, 6, 7, 8, 9, 10, 11, 11],
  );
  assert.equal(bucketIndex(-5), 0);
  assert.equal(bucketIndex(Number.NaN), 0);
});

test("percentile: interpolates inside the bucket holding the rank, bounded by the max seen", () => {
  assert.equal(percentile(emptyHist(), 0.5), null);
  // 10 samples all in 300..500: p50 is halfway through, p95 near the top.
  const h = histWith([[3, 10]]);
  assert.equal(percentile(h, 0.5), 400);
  assert.equal(percentile(h, 0.95), 490);
  // The max closes the bucket it falls in.
  assert.equal(percentile(h, 1, 420), 420);
  // 90 fast, 10 slow: p50 among the fast, p95 among the slow.
  const mixed = histWith([[0, 90], [9, 10]]);
  assert.equal(percentile(mixed, 0.5), 56);
  assert.equal(percentile(mixed, 0.95), 4000);
  // The open last bucket runs to the max (or 20 s without one).
  assert.equal(percentile(histWith([[11, 2]]), 0.5, 30_000), 20_000);
  assert.equal(percentile(histWith([[11, 2]]), 0.5), 15_000);
});

test("percentile: the estimate is within one bucket of the true value", () => {
  const values = Array.from({ length: 1000 }, (_, i) => 50 + ((i * 7919) % 6000));
  const acc = values.reduce((a, v) => addSample(a, v), emptyAcc());
  const sorted = [...values].sort((a, b) => a - b);
  for (const q of [0.5, 0.9, 0.95, 0.99]) {
    const truth = sorted[Math.ceil(q * sorted.length) - 1];
    const est = percentile(acc.hist, q, acc.maxMs)!;
    const i = bucketIndex(truth);
    const width = (i < LATENCY_BOUNDS.length ? LATENCY_BOUNDS[i] : acc.maxMs) - (i === 0 ? 0 : LATENCY_BOUNDS[i - 1]);
    assert.ok(Math.abs(est - truth) <= width, `q${q}: ${est} vs ${truth} (bucket width ${width})`);
  }
  const s = statsOf(acc);
  assert.equal(s.avgMs, Math.round(values.reduce((a, b) => a + b, 0) / values.length), "the average is exact");
});

test("histograms add element-wise and read Postgres' bigint[] strings", () => {
  assert.deepEqual(addHist([1, 2], ["3", 4, null]), [4, 6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(histOf(["1", "2"]), [1, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(histOf(null), emptyHist());
  const acc = addSample(addSample(addSample(emptyAcc(), 120), 90), null);
  assert.deepEqual([acc.timed, acc.sumMs, acc.maxMs], [2, 210, 120]);
  assert.deepEqual(statsOf(emptyAcc()), { timed: 0, avgMs: null, p50Ms: null, p95Ms: null, maxMs: null });
});

test("planWrite: timed calls fill the rollup's latency columns; untimed ones only count", () => {
  const at = new Date("2026-10-06T04:00:00Z");
  const base = { at, requestId: "00000000-0000-4000-8000-000000000009", userId: "u1", tenantId: null, flow: "ingest" as const, step: "extract", model: "m", unit: "tokens" as const };
  const plan = planWrite(
    [
      { log: { ...base, durationMs: 400 }, keep: false },
      { log: { ...base, durationMs: 2_500, status: "error" }, keep: false },
      { log: { ...base, durationMs: null }, keep: false },
    ],
    new Map(),
  );
  assert.equal(plan.daily.length, 1);
  const r = plan.daily[0];
  assert.deepEqual([r.calls, r.errors, r.timedCalls, r.durationMsSum, r.durationMsMax], [3, 1, 2, 2_900, 2_500]);
  assert.deepEqual(r.latencyHist, histWith([[3, 1], [8, 1]]));
  assert.deepEqual(plan.latency, []);
});

test("planLatency: one row per (KL day, user, scope, name); errors and untimed samples counted apart", () => {
  const at = new Date("2026-10-06T15:59:00Z"); // 23:59 in KL
  const late = new Date("2026-10-06T16:01:00Z"); // 00:01 next KL day
  const rows = planLatency([
    { at, userId: "u1", scope: "request", name: "ingest.web_text", durationMs: 800, error: false },
    { at, userId: "u1", scope: "request", name: "ingest.web_text", durationMs: 12_000, error: true },
    { at, userId: "u1", scope: "request", name: "ingest.web_text", durationMs: null, error: true },
    { at: late, userId: "u1", scope: "request", name: "ingest.web_text", durationMs: 50, error: false },
    { at, userId: null, scope: "step", name: "asr.final", durationMs: 600, error: false },
  ]);
  assert.equal(rows.length, 3);
  const day1 = rows.find((r) => r.day === "2026-10-06" && r.userId === "u1")!;
  assert.deepEqual([day1.samples, day1.errors, day1.timed, day1.durationMsSum, day1.durationMsMax], [3, 2, 2, 12_800, 12_000]);
  assert.deepEqual(day1.latencyHist, histWith([[5, 1], [11, 1]]));
  assert.ok(rows.some((r) => r.day === "2026-10-07" && r.samples === 1));
  assert.ok(rows.some((r) => r.userId === null && r.scope === "step" && r.name === "asr.final"));
});

test("upserts: both add the histogram element-wise and keep the max", () => {
  const daily = dailyUpsert(db, [
    { day: "2026-10-06", userId: null, flow: "ingest", step: "x", model: "m", unit: "tokens", calls: 1, timedCalls: 1, durationMsSum: 5, durationMsMax: 5, latencyHist: histWith([[0, 1]]) },
  ]).toSQL();
  assert.ok(daily.sql.includes(`"timed_calls" = "ai_usage_daily"."timed_calls" + excluded.timed_calls`));
  assert.ok(daily.sql.includes(`"duration_ms_sum" = "ai_usage_daily"."duration_ms_sum" + excluded.duration_ms_sum`));
  assert.ok(daily.sql.includes(`"duration_ms_max" = greatest("ai_usage_daily"."duration_ms_max", excluded.duration_ms_max)`));
  assert.ok(daily.sql.includes(`"latency_hist" = usage_hist_add("ai_usage_daily"."latency_hist", excluded.latency_hist)`));
  const lat = latencyUpsert(db, planLatency([{ at: new Date(), userId: "u1", scope: "request", name: "build.app", durationMs: 9_000, error: false }])).toSQL();
  assert.equal(lat.sql.match(/insert into/g)?.length, 1);
  assert.match(lat.sql, /^insert into "latency_daily" .* on conflict \("day","user_id","scope","name"\) do update set /);
  for (const col of ["samples", "errors", "timed", "duration_ms_sum"]) assert.ok(lat.sql.includes(`"${col}" = "latency_daily"."${col}" + excluded.${col}`), col);
  assert.ok(lat.sql.includes(`"latency_hist" = usage_hist_add("latency_daily"."latency_hist", excluded.latency_hist)`));
  // The histogram goes as one Postgres array literal of 12 counts (9 s is the 5–10 s bucket).
  assert.ok(lat.params.includes("{0,0,0,0,0,0,0,0,0,0,1,0}"));
});

test("request timing: recordRequest / timeRequest take the user from the context; a throw is an error", async () => {
  const cap = capture();
  await withUsageRequest({ flow: "build_app", userId: "u7", tenantId: null }, async () => {
    assert.equal(await timeRequest("build.app", async () => "ok"), "ok");
    await assert.rejects(timeRequest("build.app", async () => Promise.reject(new Error("no"))), /no/);
    await timeRequest("build.view.blocks", async () => ({ status: "failed" }), (r) => r.status === "failed");
    recordStep("capture.decide", 300);
  });
  recordRequest("ingest.web_text", 1_200); // outside any request: no user
  logModelCall({ model: "m", durationMs: 10 });
  await flushUsage();
  const lat = cap.latency();
  const app = lat.find((r) => r.name === "build.app")!;
  assert.deepEqual([app.userId, app.scope, app.samples, app.errors, app.timed], ["u7", "request", 2, 1, 2]);
  assert.equal(lat.find((r) => r.name === "build.view.blocks")!.errors, 1);
  assert.deepEqual(lat.find((r) => r.name === "capture.decide")!.scope, "step");
  assert.equal(lat.find((r) => r.name === "ingest.web_text")!.userId, null);
  assert.equal(cap.daily().length, 1, "timing samples never reach ai_usage_daily");
  assert.equal(cap.daily()[0].calls, 1);
});

function turn(route: TurnLog["route"], t: Partial<TurnLog["t"]>): TurnLog {
  return {
    turn_id: "v1",
    session_id: "s",
    source: "voice",
    route,
    route_detail: "",
    intent: null,
    intent_p: null,
    table: null,
    table_probabilities: {},
    jev_error: null,
    t: { end_of_speech: 0, jev_done: null, db_done: null, first_tts_audio: null, ...t },
    jev_ms: null,
    tts_chars: null,
    tts_cached_chars: null,
    schema_version: "1",
    at: new Date().toISOString(),
  };
}

test("meter: turns become request samples by route, with Jev wait and DB save steps and the conversation's own figures", async () => {
  const samples: { scope: string; name: string; durationMs: number | null; error?: boolean; userId?: string | null }[] = [];
  const saved: VoiceConversationSnapshot[] = [];
  const meter = new ConversationMeter({
    sessionId: "s",
    room: null,
    userId: "u1",
    tenantId: "00000000-0000-4000-8000-000000000001",
    stt: null,
    tts: null,
    ttsProvider: "browser",
    log: () => {},
    timing: (s) => void samples.push({ ...s, userId: s.context?.userId }),
    flush: async () => {},
    save: async (s) => void saved.push(s),
  });
  meter.turnTimed(turn("save", { jev_done: 400, db_done: 520, first_tts_audio: 900 }));
  meter.turnTimed(turn("llm", { jev_done: 380, first_tts_audio: 1_700 }));
  meter.turnTimed(turn("clarify", { jev_done: 300 })); // reply never heard
  meter.llm({ step: "llm.answer", model: "m", inputTokens: 1, outputTokens: 1, durationMs: 1_500, firstTokenMs: 350, estimated: false });
  const requests = samples.filter((s) => s.scope === "request");
  assert.deepEqual(
    requests.map((s) => [s.name, s.durationMs, s.error]),
    [
      ["ingest.voice_turn.save", 900, false],
      ["voice.answer", 1_700, false],
      ["ingest.voice_turn.clarify", null, true],
    ],
  );
  assert.ok(samples.every((s) => s.userId === "u1"));
  const steps = samples.filter((s) => s.scope === "step").map((s) => [s.name, s.durationMs]);
  assert.deepEqual(steps, [
    ["voice.jev_wait", 400],
    ["voice.db_save", 120],
    ["voice.jev_wait", 380],
    ["voice.jev_wait", 300],
    ["llm.first_token", 350],
  ]);
  await meter.close();
  const last = saved.at(-1)!;
  assert.deepEqual([last.timedTurns, last.turnLatencyMsSum, last.turnLatencyMsMax], [2, 2_600, 1_700]);
  assert.deepEqual(last.turnLatencyHist, histWith([[5, 1], [7, 1]]));
});

test("meter: a discarded preemptive stream is not timed; a finished one is", () => {
  const calls: { step?: string; durationMs: number | null }[] = [];
  const meter = new ConversationMeter({
    sessionId: "s2",
    room: null,
    userId: "u1",
    tenantId: "00000000-0000-4000-8000-000000000001",
    stt: null,
    tts: null,
    ttsProvider: "browser",
    log: (c) => void calls.push(c),
    timing: () => {},
  });
  meter.llm({ step: "llm.preemptive", model: "m", inputTokens: 1, outputTokens: 0, durationMs: 90, estimated: true });
  meter.llm({ step: "llm.answer", model: "m", inputTokens: 1, outputTokens: 1, durationMs: 800, estimated: false });
  assert.deepEqual(
    calls.map((c) => [c.step, c.durationMs]),
    [
      ["llm.preemptive", null],
      ["llm.answer", 800],
    ],
  );
  void meter.close();
});

test("turn log: every written line reaches onWrite, and a throwing listener is contained", () => {
  const logger = new TurnLogger(join(tmpdir(), `turn-log-test-${process.pid}.jsonl`), "s");
  const seen: TurnLog[] = [];
  logger.onWrite = (l) => {
    seen.push(l);
    throw new Error("listener broke");
  };
  logger.start("v1", "voice", "1", Date.now() - 50);
  logger.route("v1", { kind: "llm", reason: "query" });
  logger.firstAudio();
  logger.flush();
  assert.equal(seen.length, 1);
  assert.equal(seen[0].route, "llm");
  assert.ok(seen[0].t.first_tts_audio !== null && seen[0].t.first_tts_audio >= 50);
});

test("TTS first audio: reported once per synthesis with its source; a throwing listener is contained", () => {
  const usage = new TtsUsage();
  const got: [number, string][] = [];
  usage.onFirstAudio = (ms, source) => void got.push([ms, source]);
  usage.firstAudio(Date.now() - 200, "provider");
  usage.firstAudio(Date.now(), "cache");
  assert.equal(got.length, 2);
  assert.ok(got[0][0] >= 200 && got[0][1] === "provider");
  assert.equal(got[1][1], "cache");
  usage.onFirstAudio = () => {
    throw new Error("x");
  };
  usage.firstAudio(Date.now(), "provider");
});

test("LLM watcher: reports the time to the first content chunk", async () => {
  const reports: LlmCallUsage[] = [];
  const chunks = [{ id: "a", delta: { role: "assistant", content: "Hi" } }, { id: "a", usage: { promptTokens: 5, completionTokens: 1, promptCachedTokens: 0, totalTokens: 6 } }];
  let i = 0;
  const stream = {
    next: async () => (i < chunks.length ? { done: false, value: chunks[i++] } : { done: true, value: undefined }),
    close: () => {},
  } as unknown as llm.LLMStream;
  const ctx = { toJSON: () => ({}) } as unknown as llm.ChatContext;
  watchUsage(stream, "m", ctx, (u) => reports.push(u));
  for (let r = await stream.next(); !r.done; r = await stream.next());
  assert.equal(reports.length, 1);
  assert.equal(typeof reports[0].firstTokenMs, "number");
  const none: LlmCallUsage[] = [];
  const empty = { next: async () => ({ done: true, value: undefined }), close: () => {} } as unknown as llm.LLMStream;
  watchUsage(empty, "m", ctx, (u) => none.push(u));
  await empty.next();
  assert.equal(none[0].firstTokenMs, null);
});

test("figuresOf: error rate over every sample, averages over the timed ones", () => {
  const f = figuresOf({ count: 4, timed: 2, errors: 1, sumMs: 3_000, maxMs: 2_000, hist: histWith([[5, 1], [7, 1]]) });
  assert.deepEqual([f.count, f.timed, f.errors, f.errorRate, f.avgMs, f.maxMs], [4, 2, 1, 0.25, 1_500, 2_000]);
  assert.ok(f.p50Ms! > 750 && f.p50Ms! <= 1_000);
  assert.ok(f.p95Ms! > 1_500 && f.p95Ms! <= 2_000);
  const none = figuresOf({ count: 3, timed: 0, errors: 3, sumMs: 0, maxMs: 0, hist: emptyHist() });
  assert.deepEqual([none.avgMs, none.p50Ms, none.p95Ms, none.errorRate], [null, null, null, 1]);
});

test("ackKind: only ios and android (any case, trimmed) name the app; anything else is web", () => {
  assert.equal(ackKind("ios"), "ack.ios_capture");
  assert.equal(ackKind(" IOS "), "ack.ios_capture");
  assert.equal(ackKind("android"), "ack.android_capture");
  assert.equal(ackKind("Android\n"), "ack.android_capture");
  for (const other of ["evil", "web", "", "ios-beta", null]) assert.equal(ackKind(other), "ack.web_capture", String(other));
});
