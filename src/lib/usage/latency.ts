/**
 * Latency as aggregates: a fixed, log-spaced histogram of durations, so a daily rollup row can carry "how long" next to
 * "how many" and the reports can still give averages and percentiles without per-call rows.
 *
 * Buckets (upper bounds, inclusive, in ms): ≤100, ≤200, ≤300, ≤500, ≤750, ≤1000, ≤1500, ≤2000, ≤3000, ≤5000, ≤10000
 * and >10000. A row stores the count per bucket (`latency_hist`, bigint[12]), the sum of durations (for the exact
 * average), the number of timed samples and the largest duration (the open last bucket's upper edge). Rows add up
 * element-wise: in SQL with `usage_hist_add(a, b)` (the upsert) and the aggregate `usage_hist_sum(hist)` (the reports),
 * both created in drizzle/0000_baseline.sql.
 *
 * Percentiles are ESTIMATED from the summed histogram: the bucket holding the rank is found and the value interpolated
 * linearly inside it (from its lower to its upper bound; the last bucket's upper bound is the largest duration seen).
 * The error is at most the width of that bucket: ±100 ms below 300 ms, then ≤ 50 % of the bucket's lower bound
 * (e.g. a p95 in the 3–5 s bucket is within 2 s of the truth, typically far less since durations spread through it).
 * The average is exact (sum / timed).
 *
 * Two kinds of timing are rolled up:
 *   - model calls: ai_usage_daily gains the histogram per (day, user, flow, step, model, unit), from the call's own
 *     durationMs. Calls without a meaningful duration (the voice agent's per-minute ASR / TTS billing checkpoints, a
 *     discarded preemptive LLM stream) log durationMs null and are not timed.
 *   - timing samples: latency_daily per (day, user, scope, name). scope "request" is one user request end to end
 *     (REQUEST_KINDS); scope "step" is a stage that is not a billed call of its own (STEP_NAMES): a capture's
 *     transcribe / decide / extract stages, the voice agent's end-of-speech → ASR final, TTS first audio, LLM first
 *     token, DB save. Timing samples carry no cost and never touch ai_usage_daily, so no call is counted twice.
 */

/** Upper bound (inclusive, ms) of every bucket but the last, which holds everything above 10 s. */
export const LATENCY_BOUNDS = [100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000] as const;
export const HIST_SIZE = LATENCY_BOUNDS.length + 1;

export type Hist = number[];

/**
 * The lower edge (exclusive, ms) of every bucket, for labels and charts: bucket i holds durations in
 * (bucketEdgesMs[i], bucketEdgesMs[i + 1]] (the first from 0 inclusive); the last, (10 000, ∞), is open.
 */
export const bucketEdgesMs: readonly number[] = [0, ...LATENCY_BOUNDS];

/**
 * Where a duration sits on a chart whose x axis is one equal slot per bucket: the bucket index plus the fraction of
 * the way through that bucket's range (linear inside it, as `percentile` interpolates), so 0..HIST_SIZE. The open last
 * bucket runs to `maxMs` (the largest duration seen), or to twice its lower edge when that is unknown.
 */
export function slotPosition(ms: number, maxMs?: number | null): number {
  const v = Number.isFinite(ms) && ms > 0 ? ms : 0;
  const i = bucketIndex(v);
  const lo = bucketEdgesMs[i];
  const hi = i < LATENCY_BOUNDS.length ? LATENCY_BOUNDS[i] : Math.max(maxMs ?? 0, v, lo * 2);
  return i + (hi > lo ? Math.min(Math.max((v - lo) / (hi - lo), 0), 1) : 1);
}

export const emptyHist = (): Hist => new Array<number>(HIST_SIZE).fill(0);

/** The bucket of a duration: the first bound it does not exceed, or the last (open) bucket. */
export function bucketIndex(ms: number): number {
  const v = Number.isFinite(ms) && ms > 0 ? ms : 0;
  for (let i = 0; i < LATENCY_BOUNDS.length; i++) if (v <= LATENCY_BOUNDS[i]) return i;
  return LATENCY_BOUNDS.length;
}

/** Adds `b` into `a` element-wise (missing elements count as 0) and returns `a`. */
export function addHist(a: Hist, b: readonly (number | string | null | undefined)[] | null | undefined): Hist {
  if (!b) return a;
  for (let i = 0; i < HIST_SIZE; i++) a[i] = (a[i] ?? 0) + (Number(b[i] ?? 0) || 0);
  return a;
}

/** A histogram read from Postgres (bigint[] arrives as strings), always HIST_SIZE numbers. */
export function histOf(raw: unknown): Hist {
  return addHist(emptyHist(), Array.isArray(raw) ? (raw as (number | string | null)[]) : null);
}

/**
 * The q-quantile (0..1) estimated from a histogram (see the file comment), or null when it is empty. `maxMs` closes
 * the last bucket; without it the last bucket is taken as 10–20 s.
 */
export function percentile(hist: readonly number[], q: number, maxMs?: number | null): number | null {
  const total = hist.reduce((n, c) => n + (c > 0 ? c : 0), 0);
  if (total <= 0) return null;
  const rank = Math.min(Math.max(q, 0), 1) * total;
  let seen = 0;
  for (let i = 0; i < HIST_SIZE; i++) {
    const c = hist[i] > 0 ? hist[i] : 0;
    if (c === 0) continue;
    if (seen + c >= rank) {
      const lo = i === 0 ? 0 : LATENCY_BOUNDS[i - 1];
      let hi: number = i < LATENCY_BOUNDS.length ? LATENCY_BOUNDS[i] : Math.max(maxMs ?? 0, LATENCY_BOUNDS[LATENCY_BOUNDS.length - 1] * 2);
      // The largest duration seen also bounds any bucket it falls in.
      if (maxMs != null && maxMs > lo && maxMs < hi) hi = maxMs;
      const frac = (rank - seen) / c;
      return Math.round(lo + (hi - lo) * Math.min(Math.max(frac, 0), 1));
    }
    seen += c;
  }
  return null;
}

/** Running latency figures: what a rollup row adds up, before it is written. */
export type LatencyAcc = { timed: number; sumMs: number; maxMs: number; hist: Hist };

export const emptyAcc = (): LatencyAcc => ({ timed: 0, sumMs: 0, maxMs: 0, hist: emptyHist() });

/** Adds one duration (ms) to an accumulator; a missing or invalid duration is ignored. */
export function addSample(acc: LatencyAcc, ms: number | null | undefined): LatencyAcc {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return acc;
  const v = Math.round(ms);
  acc.timed += 1;
  acc.sumMs += v;
  if (v > acc.maxMs) acc.maxMs = v;
  acc.hist[bucketIndex(v)] += 1;
  return acc;
}

/** avg / p50 / p95 of an accumulated histogram; nulls when nothing was timed. */
export type LatencyStats = { timed: number; avgMs: number | null; p50Ms: number | null; p95Ms: number | null; maxMs: number | null };

export function statsOf(acc: { timed: number; sumMs: number; maxMs: number | null; hist: readonly number[] }): LatencyStats {
  if (!(acc.timed > 0)) return { timed: 0, avgMs: null, p50Ms: null, p95Ms: null, maxMs: null };
  return {
    timed: acc.timed,
    avgMs: Math.round(acc.sumMs / acc.timed),
    p50Ms: percentile(acc.hist, 0.5, acc.maxMs),
    p95Ms: percentile(acc.hist, 0.95, acc.maxMs),
    maxMs: acc.maxMs,
  };
}

export { LATENCY_SCOPES, type LatencyScope } from "@/lib/db/schema";

/**
 * End-to-end request kinds. The dashboard's "ingestion" figure is every `ingest.*` kind, "app build" is `build.app`.
 *   ingest.web_text / ingest.web_voice    a web capture end to end: POST /api/capture handler entry → its background job
 *                                         finished (voice includes upload + ASR); a job resumed after a restart is timed
 *                                         from that attempt's start
 *   ack.web_capture                       POST /api/capture handler entry → 202 (entry stored, audio in S3): how long the
 *                                         person waits before they can carry on. Not under ingest.*, so it does not
 *                                         dilute the ingestion figure
 *   ack.ios_capture / ack.android_capture the same, for a capture sent by the Expo app (its `x-client` header); see ackKind.
 *                                         Its end-to-end figure stays under ingest.web_* (one pipeline, one job)
 *   ingest.voice_turn.save|clarify|correct the voice agent: end of the user's turn → first audio of the reply
 *   voice.answer                          the same, for a turn the LLM answered (route "llm")
 *   build.app                             one app build: blueprint → checks → rows saved (generate route or chat tool)
 *   build.view.blocks                     one designed view (design route or the chat's design_view tool)
 *   build.chat_reply                      one build-chat turn: request → the reply stream ended (tools included)
 */
export const REQUEST_KINDS = [
  "ingest.web_text",
  "ingest.web_voice",
  "ingest.voice_turn.save",
  "ingest.voice_turn.clarify",
  "ingest.voice_turn.correct",
  "ack.web_capture",
  "ack.ios_capture",
  "ack.android_capture",
  "voice.answer",
  "build.app",
  "build.view.blocks",
  "build.chat_reply",
] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];

/**
 * The acknowledgement kind of a capture, from the request's `x-client` header (CLIENT_HEADER in the shared contracts).
 * Only "ios" and "android" (any case, surrounding spaces ignored) count as the app; anything else, or no header, is web,
 * so a client cannot invent a kind.
 */
export function ackKind(header: string | null): RequestKind {
  const client = header?.trim().toLowerCase();
  if (client === "ios") return "ack.ios_capture";
  if (client === "android") return "ack.android_capture";
  return "ack.web_capture";
}

/**
 * Stage timings that are not billed calls (scope "step").
 *   capture.transcribe / capture.decide / capture.extract   a web capture's stages (captures.timings)
 *   capture.list_collections / capture.storage / capture.parse / capture.extract_wait   the same capture's smaller
 *                        stages: loading the tables (cached), storing the audio (or waiting for it), the deterministic
 *                        parse, and waiting for a speculative extraction after Jev answered
 *   capture.receive / capture.to_routed   the upload's body read in full by the capture route (from the handler's
 *                        start), and the request's start → "routed" (the card's "Saving to <App>"): the server's share of
 *                        the tap-to-saved target (a request's first attempt only)
 *   capture.queued / capture.recent   accepted → the job started (waiting for a queue slot), and waiting for the
 *                        tenant's last table (the speculation's guess, read from the database once per process)
 *   asr.final            voice agent: the user stopped speaking (audio clock) → the ASR's final transcript arrived
 *   tts.first_audio      voice agent: text handed to the TTS provider → its first audio frame (a cache miss)
 *   tts.first_audio.cached  the same, served from the phrase cache
 *   llm.first_token      voice agent: LLM request → first streamed token
 *   voice.jev_wait       voice agent: end of turn → the router's (Jev) answer was in hand
 *   voice.db_save        voice agent: the record write of a "save" turn
 * Not listed here because the name carries the component type: `card.<type>`, one app-page card's query from start to
 * data (src/lib/usage/card-timing.ts), e.g. card.chart, card.kanban.
 */
export const STEP_NAMES = [
  "capture.transcribe",
  "capture.decide",
  "capture.extract",
  "capture.list_collections",
  "capture.storage",
  "capture.parse",
  "capture.extract_wait",
  "capture.queued",
  "capture.recent",
  "capture.receive",
  "capture.to_routed",
  "asr.final",
  "tts.first_audio",
  "tts.first_audio.cached",
  "llm.first_token",
  "voice.jev_wait",
  "voice.db_save",
] as const;
export type StepName = (typeof STEP_NAMES)[number];
