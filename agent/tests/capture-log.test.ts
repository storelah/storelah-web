/**
 * The per-capture log line (src/lib/ingest/capture-log.ts) and the capture jobs' settings from the environment
 * (src/lib/ingest/capture-jobs.ts captureJobSettings). No network, no database.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { DrizzleQueryError } from "drizzle-orm";
import { captureLine, clipTranscript, failureCode, logCapture, tenantTag, TRANSCRIPT_CHARS } from "@/lib/ingest/capture-log";

const obs = { tenantId: "8a3f0c1e-0000-4000-8000-000000000001", captureId: "cap-1", kind: "voice", stage: "saving", timings: { transcribe: 900, decide: 400 }, ms: 1600 };

test("a saved capture: table, confidence, extract path, stt model and timings; tenant hashed; transcript clipped", () => {
  const line = captureLine(obs, {
    id: "cap-1",
    kind: "voice",
    status: "saved",
    transcript: "Planted three tomato seedlings in the north bed after the rain stopped",
    confidence: 0.91234,
    recordIds: ["r1"],
    decision: {
      model: "jev-latest",
      app: { id: "a", name: "Garden Journal" },
      target: { collectionId: "c", key: "plantings", label: "Plantings" },
      targetConfidence: 0.93,
      rawConfidence: 0.88,
      calibration: { raw: 0.88, value: 0.93, n: 40, applied: true },
      route: { noneDiscounted: true },
      memory: [{ transcript: "Planted two", collectionId: "c", similarity: 0.6, strong: true }],
      extractPath: "llm-speculative",
      stt: { route: "openrouter", model: "x-ai/grok-stt-1.0", attempts: 2, hedged: false, keyterms: 12 },
    },
    timings: { transcribe: 910, decide: 410, total: 1580 },
  });
  assert.equal(line.evt, "capture");
  assert.equal(line.tenant, tenantTag(obs.tenantId));
  assert.ok(!JSON.stringify(line).includes(obs.tenantId), "never the tenant id itself");
  assert.deepEqual([line.status, line.app, line.table, line.extractPath, line.records], ["saved", "Garden Journal", "Plantings", "llm-speculative", 1]);
  assert.deepEqual([line.confidence, line.confidenceRaw, line.confidenceCalibrated], [0.912, 0.88, 0.93]);
  assert.deepEqual([line.memory, line.noneDiscounted], [1, true]);
  assert.deepEqual(line.stt, { route: "openrouter", model: "x-ai/grok-stt-1.0", attempts: 2, keyterms: 12 });
  assert.deepEqual(line.timings, { transcribe: 910, decide: 410, total: 1580 }, "the row's timings win");
  assert.equal((line.transcript as string).length, TRANSCRIPT_CHARS + 1);
});

test("raw confidence only when the curve was not applied; dedup is flagged", () => {
  const line = captureLine(obs, {
    id: "cap-9",
    kind: "voice",
    status: "saved",
    decision: {
      targetConfidence: 0.7,
      rawConfidence: 0.7,
      calibration: { raw: 0.7, value: 0.7, n: 0, applied: false },
      duplicateOf: "cap-8",
    },
  });
  assert.deepEqual([line.confidenceRaw, line.confidenceCalibrated, line.duplicateOf], [0.7, undefined, "cap-8"]);
});

test("a held capture names its top suggestion and why it was held", () => {
  const line = captureLine(obs, {
    id: "cap-2",
    kind: "text",
    status: "needs_confirmation",
    error: "Not sure where this goes",
    decision: { targetConfidence: 0.41, suggestions: [{ appName: "Market Stall", label: "Sales" }], rescued: { extractPath: "llm" } },
  });
  assert.deepEqual([line.app, line.table, line.held, line.extractPath, line.reason], ["Market Stall", "Sales", "unsure", "llm", "unsure"]);
  const unfilled = captureLine(obs, { id: "cap-3", kind: "text", status: "needs_confirmation", decision: { unfilled: "nothing_found", target: { label: "Sessions" } } });
  assert.equal(unfilled.held, "unfilled:nothing_found");
  assert.equal(unfilled.reason, "unfilled:nothing_found");
  const unread = captureLine(obs, { id: "cap-5", kind: "voice", status: "needs_confirmation", error: "Couldn't read this one, fill it in.", decision: { unfilled: "extract_failed", extractPath: "llm" } });
  assert.deepEqual([unread.held, unread.reason, unread.extractPath], ["unfilled:extract_failed", "unfilled:extract_failed", "llm"]);
  const numbers = captureLine(obs, { id: "cap-4", kind: "voice", status: "needs_confirmation", error: "Check the amounts.", decision: { numberCheck: { kinds: ["unsaid"], held: true } } });
  assert.deepEqual([numbers.held, numbers.reason, numbers.numberCheck], ["numbers", "numbers", "unsaid"]);
  // The hold's question can name the person's amounts; the line never carries it.
  assert.doesNotMatch(JSON.stringify(numbers), /Check the amounts/);
});

test("a thrown attempt: status error, the stage it reached, a code and never the message", () => {
  class SttFailedError extends Error {
    failures = ["timeout", "http_429"];
    constructor() {
      super("speech-to-text failed: Provider returned 429 secret");
      this.name = "SttFailedError";
    }
  }
  const line = captureLine({ ...obs, stage: "transcribing" }, null, new SttFailedError());
  assert.deepEqual([line.status, line.stage, line.reason], ["error", "transcribing", "SttFailedError[timeout,http_429]"]);
  assert.ok(!JSON.stringify(line).includes("secret"));
  assert.equal(failureCode(Object.assign(new Error("x"), { status: 503 })), "Error:http_503");
  assert.equal(failureCode("nope"), "error");
  // A failed query's message lists its bound values; the code is its class and the database's SQLSTATE only.
  const query = new DrizzleQueryError("select … where transcript % $1", ["Oh Seung Min owes forty", "tenant-uuid"], Object.assign(new Error("canceling statement"), { code: "57014" }));
  assert.equal(failureCode(query), "DrizzleQueryError:57014");
});

test("a failed capture logs a fixed code, never its text", async () => {
  process.env.DATABASE_URL ??= "postgres://unused@127.0.0.1:1/unused";
  const { STT_FAILED_MESSAGE } = await import("@/lib/ai/asr");
  const { TABLE_FULL_MESSAGE } = await import("@storelah/shared/domain/limits");
  const reason = (error: string) => captureLine(obs, { id: "cap-f", kind: "voice", status: "failed", error }).reason;
  assert.equal(reason(STT_FAILED_MESSAGE), "stt_failed");
  assert.equal(reason("No app to save into yet."), "no_apps");
  assert.equal(reason("This did not match any of your apps."), "no_match");
  const { ONLY_PLACE_ERROR } = await import("@storelah/shared/capture/held-reason");
  assert.equal(reason(ONLY_PLACE_ERROR), "only_place");
  assert.equal(reason(TABLE_FULL_MESSAGE), "limit");
  assert.equal(reason("This table only has room for 3 more entries (10,000 max)."), "limit");
  assert.equal(reason("Rent 1234 for Oh Seung Min"), "failed");
});

test("clipTranscript keeps one line; logCapture prints one JSON line and honours CAPTURE_LOG=off", () => {
  assert.equal(clipTranscript("  a\n b  "), "a b");
  const lines: string[] = [];
  const [info, warn] = [console.info, console.warn];
  console.info = (m: string) => void lines.push(m);
  console.warn = (m: string) => void lines.push(m);
  try {
    logCapture(obs, { id: "cap-4", kind: "voice", status: "failed", error: "Nothing was heard." });
    process.env.CAPTURE_LOG = "off";
    logCapture(obs, { id: "cap-5", kind: "voice", status: "saved" });
  } finally {
    delete process.env.CAPTURE_LOG;
    [console.info, console.warn] = [info, warn];
  }
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^\[capture\] \{"evt":"capture",/);
  assert.equal(JSON.parse(lines[0].slice("[capture] ".length)).reason, "nothing_heard");
});

test("captureJobSettings: the sweep and retry knobs come from the environment, bad values keep the defaults", async () => {
  process.env.DATABASE_URL ??= "postgres://unused@127.0.0.1:1/unused";
  const { captureJobSettings, SWEEP_DEFAULTS } = await import("@/lib/ingest/capture-jobs");
  const { DEFAULTS } = await import("@/lib/ingest/jobs");
  assert.deepEqual(captureJobSettings({}), { ...DEFAULTS, ...SWEEP_DEFAULTS });
  const s = captureJobSettings({ CAPTURE_JOB_SWEEP_MS: "15000", CAPTURE_JOB_FIRST_SWEEP_MS: "1000", CAPTURE_JOB_SWEEP_LIMIT: "25.7", CAPTURE_JOB_RETRY_MS: "500", CAPTURE_JOB_STALE_MS: "-1" });
  assert.deepEqual([s.sweepMs, s.firstSweepMs, s.sweepLimit, s.retryDelayMs, s.staleMs], [15_000, 1_000, 25, 500, DEFAULTS.staleMs]);
});

test("a spoken change is logged by a fixed code, never its values", () => {
  const changed = { recordId: "r1", name: "Chicken rice", collectionId: "c", table: "Expenses", app: "Expenses", appSlug: "expenses", before: { amount: 12 }, after: { amount: 15 } };
  const base = { id: "cap-9", kind: "voice", transcript: "change the chicken rice to 15", confidence: 1, recordIds: [], timings: {} };
  const saved = captureLine(obs, { ...base, status: "saved", decision: { changed: { ...changed, applied: true } } });
  const locked = captureLine(obs, { ...base, status: "failed", error: "Nothing changed yet. Check it and confirm.", decision: { changed: { ...changed, applied: false } } });
  const refused = captureLine(obs, { ...base, status: "failed", error: "Couldn't hear the new number.", decision: { changeRefused: { reason: "unsaid" } } });
  assert.deepEqual([saved.reason, locked.reason, refused.reason], ["changed", "change_locked", "change_refused:unsaid"]);
  for (const line of [saved, locked, refused]) assert.ok(!JSON.stringify(line).includes("Chicken rice") && !JSON.stringify(line).includes('"amount"'));
});
