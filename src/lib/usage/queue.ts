/**
 * The usage write path: an in-process buffer flushed in batches into the daily rollup (ai_usage_daily), the
 * free-quota totals (model_usage) and, for the calls the debug-log setting keeps, the per-call log (ai_usage_log).
 *
 * A model call only pushes a plain object onto an array (`logModelCall`, synchronous, O(1), never throws), so logging
 * adds no latency to the call and cannot fail it. A timer flushes the buffer every FLUSH_MS, or at once when BATCH
 * rows are waiting. A flush groups its batch in memory by (KL day, user, flow, step, model, unit) and writes, in ONE
 * transaction through the owner connection (none of these tables is tenant-scoped): one multi-row
 * `INSERT ... ON CONFLICT DO UPDATE SET x = ai_usage_daily.x + excluded.x` for the rollup, one for model_usage, and one
 * multi-row INSERT of the kept log rows. A retried batch is therefore never counted twice, and the rollup grows with
 * days × users × distinct (flow, step, model), not with calls. Money and usage figures come from the rollup only.
 *
 * The per-call log is a bounded DEBUG log (payload view, recent errors), set by environment:
 *   USAGE_CALL_LOG         off | errors | sample (default: errors + a sample of requests) | all
 *   USAGE_CALL_LOG_SAMPLE  the share of requests sampled in "sample" mode, 0..1, default 0.02. Sampling is per request
 *                          (a hash of the request id), so a sampled build or voice conversation keeps ALL its calls.
 *   USAGE_CALL_LOG_DAYS    rows older than this many days are deleted, default 14. The purge runs lazily: at most
 *                          once an hour after a successful flush, in chunks of PURGE_CHUNK rows, at most PURGE_CHUNKS.
 * A call's payload is only trimmed and kept when its row is logged; `payload` may be a function, evaluated only then.
 *
 * Rows are costed at flush from an in-memory copy of payload.ai_models (the Payload admin's price list), reloaded
 * every PRICES_TTL_MS; `priceOf` / `costOf` expose the same cache (the voice meter costs its conversations with it). A
 * model the catalogue does not know is added to it with zero prices, so it shows up in /admin/models for an admin to
 * price.
 *
 * Latency (src/lib/usage/latency.ts): a call's durationMs is added to its rollup row's histogram, sum and max
 * (`timed_calls`); a call logged with durationMs null (no meaningful latency, e.g. a per-minute billing checkpoint) is
 * counted and costed but not timed. Timing samples that are not billed calls (`logTiming`: one request end to end, or
 * a stage inside one) share the buffer, the flush and the transaction, and go to latency_daily with the same additive
 * upsert; they never touch ai_usage_daily, model_usage or the debug log.
 *
 * Units: a "tokens" row costs input_tokens × input price + output_tokens × output price, per 1M. A "seconds" (ASR
 * audio sent) or "chars" (TTS characters) row costs quantity × input price per 1M; its token columns stay 0 and so do
 * the model_usage token totals (only `calls` counts it). See costRow.
 *
 * When the database is unreachable a batch goes back to the front of the buffer and is retried with exponential
 * backoff, up to MAX_ATTEMPTS; the buffer is capped at MAX_BUFFER, dropping the oldest rows with a warning, so an
 * outage costs usage rows, never memory or requests. Exit signals trigger a best-effort last flush. The state lives
 * on globalThis, so a dev hot reload keeps the buffer and does not start a second timer.
 */
import { inArray, lt, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import type { UsageFlow, UsageUnit } from "@/lib/db/schema";
import { currentUsage, type UsageContext } from "./context";
import { klDayOf } from "./day";
import { addSample, emptyAcc, emptyHist, type LatencyScope, type RequestKind, type StepName } from "./latency";
import { fitPayload, type UsagePayload } from "./payload";
import { aiModels } from "@/lib/db/payload-tables";

const FLUSH_MS = 2_000;
const BATCH = 50;
const MAX_BUFFER = 5_000;
const MAX_ATTEMPTS = 5;
const MAX_BACKOFF_MS = 60_000;
const PRICES_TTL_MS = 60_000;
const PURGE_EVERY_MS = 60 * 60_000;
const PURGE_CHUNK = 5_000;
const PURGE_CHUNKS = 20;

/** One model call as the call site knows it; who and which flow come from the usage context. */
export type ModelCall = {
  model: string;
  provider?: string;
  /** Overrides the context's step for this one call (e.g. "asr"). */
  step?: string;
  inputTokens?: number;
  outputTokens?: number;
  /** What the call is billed by; default "tokens". "seconds" and "chars" rows carry their units in `quantity`. */
  unit?: UsageUnit;
  /** Seconds of audio sent (unit "seconds") or characters synthesised (unit "chars"); ignored on a tokens row. */
  quantity?: number;
  /** How long the call took; null when the call has no meaningful latency (a billing checkpoint), so it is not timed. */
  durationMs: number | null;
  error?: unknown;
  /** What was sent and returned; kept only when the call lands in the debug log. A function is called only then. */
  payload?: UsagePayload | (() => UsagePayload);
  /** The context captured when the model was created, used when the call itself runs outside any (a stream pulled later). */
  context?: UsageContext;
};

/** A call as observers see it (observeUsage): what it billed, before costing. */
export type UsageEvent = {
  flow: UsageFlow;
  step: string;
  model: string;
  unit: UsageUnit;
  inputTokens: number;
  outputTokens: number;
  quantity: number;
  status: "ok" | "error";
};

type LogFields = Omit<typeof t.aiUsageLog.$inferInsert, "inputCost" | "outputCost" | "currency">;
/** A buffered call: its fields, whether the debug log keeps it, and what the flush needs that is not stored. */
type CallRow = { kind?: "call"; log: LogFields; keep: boolean; provider: string; attempts: number };
/** A timing sample that is not a billed call (latency_daily). */
export type TimingFields = { at: Date; userId: string | null; scope: LatencyScope; name: string; durationMs: number | null; error: boolean };
type TimingRow = { kind: "timing"; timing: TimingFields; attempts: number };
type Row = CallRow | TimingRow;
const isTiming = (r: Row): r is TimingRow => r.kind === "timing";
export type Price = { input: number; output: number; currency: string };
export type DailyRow = typeof t.aiUsageDaily.$inferInsert;
export type LogRow = typeof t.aiUsageLog.$inferInsert;
export type LatencyRow = typeof t.latencyDaily.$inferInsert;
export type ModelTotal = { model: string; inputTokens: number; outputTokens: number; calls: number };
/** What one flush writes, in one transaction. */
export type UsageWrite = { daily: DailyRow[]; totals: ModelTotal[]; log: LogRow[]; latency: LatencyRow[] };

export const CALL_LOG_MODES = ["off", "errors", "sample", "all"] as const;
export type CallLogMode = (typeof CALL_LOG_MODES)[number];
export type CallLogSettings = { mode: CallLogMode; sampleRate: number; days: number };

type State = {
  buffer: Row[];
  timer: ReturnType<typeof setTimeout> | null;
  flushing: Promise<void> | null;
  failures: number;
  dropped: number;
  written: number;
  logged: number;
  prices: Map<string, Price> | null;
  pricesAt: number;
  purgedAt: number;
  purging: Promise<number> | null;
  exitHooked: boolean;
  observers: Map<string, (e: UsageEvent) => void>;
  /** Test seam: replaces the database write, to show a failing flush never reaches the caller. */
  writer: ((write: UsageWrite) => Promise<void>) | null;
  /** Test seam: a fixed price list instead of payload.ai_models (models missing from it cost nothing). */
  testPrices: Map<string, Price> | null;
};

const g = globalThis as unknown as { aiUsageQueue?: State };
const state: State = (g.aiUsageQueue ??= {
  buffer: [],
  timer: null,
  flushing: null,
  failures: 0,
  dropped: 0,
  written: 0,
  logged: 0,
  prices: null,
  pricesAt: 0,
  purgedAt: 0,
  purging: null,
  exitHooked: false,
  observers: new Map(),
  writer: null,
  testPrices: null,
});
// A hot reload may keep a state object from before these fields existed.
state.observers ??= new Map();
state.logged ??= 0;
state.purgedAt ??= 0;

const nonNegInt = (n: number | undefined) => (Number.isFinite(n) && n! > 0 ? Math.round(n!) : 0);
/** numeric(16,4): four decimals is a tenth of a millisecond of audio, finer than anything billed. */
const nonNegQty = (n: number | undefined) => (Number.isFinite(n) && n! > 0 ? Math.round(n! * 1e4) / 1e4 : 0);

function errorMessage(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  return msg.slice(0, 1_000);
}

/** The debug log's settings, read from the environment on every call (cheap; tests and a restart may change them). */
export function callLogSettings(): CallLogSettings {
  const raw = (process.env.USAGE_CALL_LOG ?? "").trim().toLowerCase();
  const mode: CallLogMode = (CALL_LOG_MODES as readonly string[]).includes(raw) ? (raw as CallLogMode) : "sample";
  const rate = Number(process.env.USAGE_CALL_LOG_SAMPLE);
  const days = Number(process.env.USAGE_CALL_LOG_DAYS);
  return {
    mode,
    sampleRate: process.env.USAGE_CALL_LOG_SAMPLE && Number.isFinite(rate) ? Math.min(1, Math.max(0, rate)) : 0.02,
    days: Number.isFinite(days) && days >= 1 ? Math.floor(days) : 14,
  };
}

/** A request id's place in [0, 1): FNV-1a, so every process samples the same requests. */
export function sampleSlot(requestId: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < requestId.length; i++) {
    h ^= requestId.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) / 2 ** 32;
}

/** Whether the debug log keeps a call: by mode, errors always (except "off"), a sampled request's calls all. */
export function keepsCall(s: CallLogSettings, requestId: string, isError: boolean): boolean {
  switch (s.mode) {
    case "off":
      return false;
    case "all":
      return true;
    case "errors":
      return isError;
    case "sample":
      return isError || sampleSlot(requestId) < s.sampleRate;
  }
}

/**
 * Logs one model call. Synchronous and exception-proof: whatever goes wrong here is swallowed, so the caller's
 * result is never affected.
 */
export function logModelCall(call: ModelCall): void {
  try {
    const ctx = currentUsage() ?? call.context;
    const flow = ctx?.flow ?? "other";
    const unit = call.unit ?? "tokens";
    const requestId = ctx?.requestId ?? crypto.randomUUID();
    const isError = call.error !== undefined;
    const keep = keepsCall(callLogSettings(), requestId, isError);
    let payload: UsagePayload | null = null;
    if (keep && call.payload) {
      try {
        payload = fitPayload(typeof call.payload === "function" ? call.payload() : call.payload);
      } catch {
        // A payload that cannot be built never costs the row.
      }
    }
    const row: Row = {
      provider: call.provider ?? "dashscope",
      attempts: 0,
      keep,
      log: {
        at: new Date(),
        requestId,
        userId: ctx?.userId ?? null,
        tenantId: ctx?.tenantId ?? null,
        flow,
        step: call.step ?? ctx?.step ?? flow,
        model: call.model,
        inputTokens: nonNegInt(call.inputTokens),
        outputTokens: nonNegInt(call.outputTokens),
        unit,
        quantity: unit === "tokens" ? 0 : nonNegQty(call.quantity),
        durationMs: call.durationMs == null || !Number.isFinite(call.durationMs) ? null : Math.max(0, Math.round(call.durationMs)),
        status: isError ? "error" : "ok",
        error: isError ? errorMessage(call.error) : null,
        payload,
      },
    };
    pushRow(row);
    notify(row.log);
  } catch (e) {
    console.warn("usage log: could not record a model call", e);
  }
}

/**
 * Logs one timing sample that is not a billed call: a request end to end (scope "request", named by its kind) or a
 * stage inside one (scope "step"). The user comes from the usage context (or `context`). Synchronous and
 * exception-proof, like logModelCall: it only pushes onto the buffer.
 */
export function logTiming(sample: { scope: LatencyScope; name: string; durationMs: number | null; error?: boolean; context?: UsageContext; at?: Date }): void {
  try {
    const ctx = currentUsage() ?? sample.context;
    const ms = sample.durationMs;
    pushRow({
      kind: "timing",
      attempts: 0,
      timing: {
        at: sample.at ?? new Date(),
        userId: ctx?.userId ?? null,
        scope: sample.scope,
        name: sample.name.slice(0, 200),
        durationMs: ms == null || !Number.isFinite(ms) || ms < 0 ? null : Math.round(ms),
        error: !!sample.error,
      },
    });
  } catch (e) {
    console.warn("usage log: could not record a timing", e);
  }
}

/** One request end to end (see REQUEST_KINDS). */
export function recordRequest(kind: RequestKind, durationMs: number | null, opts: { error?: boolean; context?: UsageContext } = {}): void {
  logTiming({ scope: "request", name: kind, durationMs, ...opts });
}

/** One stage inside a request that is not a billed call of its own (see STEP_NAMES). */
export function recordStep(name: StepName, durationMs: number | null, opts: { error?: boolean; context?: UsageContext } = {}): void {
  logTiming({ scope: "step", name, durationMs, ...opts });
}

/**
 * Times `fn` as one request of `kind`, in the usage context current at the call: its duration from now until it
 * settles; an error when it throws or `failed(result)` says so. Recording never changes the result or the error.
 */
export async function timeRequest<T>(kind: RequestKind, fn: () => Promise<T>, failed?: (result: T) => boolean): Promise<T> {
  const context = currentUsage();
  const started = Date.now();
  try {
    const result = await fn();
    let error = false;
    try {
      error = failed ? failed(result) : false;
    } catch {}
    recordRequest(kind, Date.now() - started, { error, context });
    return result;
  } catch (e) {
    recordRequest(kind, Date.now() - started, { error: true, context });
    throw e;
  }
}

function notify(r: LogFields) {
  const observer = state.observers.get(r.requestId);
  if (!observer) return;
  try {
    observer({
      flow: r.flow,
      step: r.step,
      model: r.model,
      unit: r.unit ?? "tokens",
      inputTokens: r.inputTokens ?? 0,
      outputTokens: r.outputTokens ?? 0,
      quantity: r.quantity ?? 0,
      status: r.status ?? "ok",
    });
  } catch (e) {
    console.warn("usage log: an observer threw", e);
  }
}

/**
 * Calls `fn` with every call logged under `requestId` (in this process), as it is logged. The voice meter uses it to
 * total its conversation without reading usage rows back. Returns the unsubscribe.
 */
export function observeUsage(requestId: string, fn: (e: UsageEvent) => void): () => void {
  state.observers.set(requestId, fn);
  return () => {
    if (state.observers.get(requestId) === fn) state.observers.delete(requestId);
  };
}

function pushRow(row: Row) {
  if (state.buffer.length >= MAX_BUFFER) {
    state.buffer.shift();
    if (state.dropped++ % 1_000 === 0) console.warn(`usage log: buffer full, dropped ${state.dropped} oldest row(s) so far`);
  }
  state.buffer.push(row);
  hookExit();
  if (state.buffer.length >= BATCH && state.failures === 0) schedule(0);
  else schedule(FLUSH_MS);
}

function schedule(ms: number) {
  if (state.timer) {
    if (ms > 0) return;
    clearTimeout(state.timer);
  }
  state.timer = setTimeout(() => {
    state.timer = null;
    void flushUsage();
  }, ms);
  // The timer alone never keeps a script alive; beforeExit flushes what is left.
  state.timer.unref?.();
}

/**
 * Writes everything buffered, in batches. Never throws. Concurrent callers share the flush in progress.
 * Resolves once the buffer was written or put back for a retry.
 */
export function flushUsage(): Promise<void> {
  if (state.flushing) return state.flushing;
  // Cleared in a .finally on the outer promise, not inside the body: with an empty buffer the body completes
  // synchronously, and a reset there would run before this assignment and leave a settled promise in place for good.
  state.flushing = (async () => {
    try {
      while (state.buffer.length > 0) {
        const batch = state.buffer.splice(0, BATCH * 4);
        try {
          state.logged += await writeBatch(batch);
          state.written += batch.length;
          state.failures = 0;
        } catch (e) {
          state.failures++;
          const retry = batch.filter((r) => ++r.attempts < MAX_ATTEMPTS);
          const lost = batch.length - retry.length;
          // Back to the front, oldest first, within the cap.
          const overflow = Math.max(0, retry.length + state.buffer.length - MAX_BUFFER);
          state.buffer.unshift(...retry.slice(overflow));
          state.dropped += overflow;
          const backoff = Math.min(MAX_BACKOFF_MS, FLUSH_MS * 2 ** state.failures);
          console.warn(`usage log: flush failed (${errorMessage(e)}); ${lost ? `gave up on ${lost} row(s), ` : ""}retrying in ${backoff / 1000}s`);
          if (lost) state.dropped += lost;
          schedule(backoff);
          return;
        }
      }
      // Everything written: a good moment for the hourly purge of the debug log (not awaited, never throws).
      if (!state.writer) void purgeCallLog();
    } catch (e) {
      console.warn("usage log: flush crashed", e);
    }
  })().finally(() => {
    state.flushing = null;
  });
  return state.flushing;
}

/**
 * The cost of one row at a price per 1M units. Tokens: input and output tokens at their own prices. Seconds and
 * characters: quantity at the input price (providers price audio and characters one way), so e.g. 12.5 s of ASR at
 * USD 90 / 1M s is 0.001125 and 400 TTS characters at USD 10 / 1M is 0.004.
 */
export function costRow(r: { unit?: UsageUnit | null; quantity?: number | null; inputTokens?: number | null; outputTokens?: number | null }, p: Price): { inputCost: number; outputCost: number } {
  if (r.unit && r.unit !== "tokens") return { inputCost: ((r.quantity ?? 0) * p.input) / 1e6, outputCost: 0 };
  return { inputCost: ((r.inputTokens ?? 0) * p.input) / 1e6, outputCost: ((r.outputTokens ?? 0) * p.output) / 1e6 };
}

/**
 * Costs a batch and splits it into what one flush writes: the rollup rows (grouped in memory by day, user, flow, step,
 * model and unit, sorted by that key so concurrent writers lock rows in the same order), the model_usage totals, and
 * the log rows the debug-log setting kept. Pure: exported for tests.
 */
export function planWrite(rows: { log: LogFields; keep: boolean }[], prices: Map<string, Price>, timings: TimingFields[] = []): UsageWrite {
  type Daily = DailyRow & { calls: number; errors: number; inputTokens: number; outputTokens: number; quantity: number; cost: number; timedCalls: number; durationMsSum: number; durationMsMax: number; latencyHist: number[] };
  const daily = new Map<string, Daily>();
  const totals = new Map<string, ModelTotal>();
  const log: LogRow[] = [];
  for (const { log: r, keep } of rows) {
    const p = prices.get(r.model) ?? { input: 0, output: 0, currency: "USD" };
    const costs = costRow(r, p);
    const unit = r.unit ?? "tokens";
    const day = klDayOf(r.at ?? new Date());
    const key = JSON.stringify([day, r.userId ?? null, r.flow, r.step, r.model, unit]);
    let d = daily.get(key);
    if (!d) {
      d = {
        day,
        userId: r.userId ?? null,
        tenantId: null,
        flow: r.flow,
        step: r.step,
        model: r.model,
        unit,
        calls: 0,
        errors: 0,
        inputTokens: 0,
        outputTokens: 0,
        quantity: 0,
        cost: 0,
        currency: p.currency,
        timedCalls: 0,
        durationMsSum: 0,
        durationMsMax: 0,
        latencyHist: emptyHist(),
      };
      daily.set(key, d);
    }
    if (r.durationMs != null) {
      const acc = addSample({ timed: d.timedCalls, sumMs: d.durationMsSum, maxMs: d.durationMsMax, hist: d.latencyHist }, r.durationMs);
      d.timedCalls = acc.timed;
      d.durationMsSum = acc.sumMs;
      d.durationMsMax = acc.maxMs;
    }
    d.calls += 1;
    if (r.status === "error") d.errors += 1;
    d.inputTokens += r.inputTokens ?? 0;
    d.outputTokens += r.outputTokens ?? 0;
    d.quantity += r.quantity ?? 0;
    d.cost += costs.inputCost + costs.outputCost;
    if (r.tenantId) d.tenantId = r.tenantId;

    const tot = totals.get(r.model) ?? { model: r.model, inputTokens: 0, outputTokens: 0, calls: 0 };
    tot.inputTokens += r.inputTokens ?? 0;
    tot.outputTokens += r.outputTokens ?? 0;
    tot.calls += 1;
    totals.set(r.model, tot);

    if (keep) log.push({ ...r, ...costs, currency: p.currency });
  }
  const sorted = [...daily].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, d]) => ({ ...d, quantity: Math.round(d.quantity * 1e4) / 1e4 }));
  return { daily: sorted, totals: [...totals.values()].sort((a, b) => (a.model < b.model ? -1 : a.model > b.model ? 1 : 0)), log, latency: planLatency(timings) };
}

/**
 * Groups timing samples by (KL day, user, scope, name) into latency_daily rows, sorted by that key like the rollup.
 * Every sample counts in `samples` (and `errors` when it failed); one with a duration also in the histogram. Pure.
 */
export function planLatency(samples: TimingFields[]): LatencyRow[] {
  const rows = new Map<string, LatencyRow & { samples: number; errors: number; acc: ReturnType<typeof emptyAcc> }>();
  for (const s of samples) {
    const day = klDayOf(s.at);
    const key = JSON.stringify([day, s.userId, s.scope, s.name]);
    let r = rows.get(key);
    if (!r) {
      r = { day, userId: s.userId, scope: s.scope, name: s.name, samples: 0, errors: 0, acc: emptyAcc() };
      rows.set(key, r);
    }
    r.samples += 1;
    if (s.error) r.errors += 1;
    addSample(r.acc, s.durationMs);
  }
  return [...rows]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, { acc, ...r }]) => ({ ...r, timed: acc.timed, durationMsSum: acc.sumMs, durationMsMax: acc.maxMs, latencyHist: acc.hist }));
}

type Executor = Pick<typeof db, "insert">;

/** The rollup upsert: ONE statement adding the batch's groups onto the rows already there. */
export function dailyUpsert(ex: Executor, rows: DailyRow[]) {
  const d = t.aiUsageDaily;
  return ex
    .insert(d)
    .values(rows)
    .onConflictDoUpdate({
      target: [d.day, d.userId, d.flow, d.step, d.model, d.unit],
      set: {
        calls: sql`${d.calls} + excluded.calls`,
        errors: sql`${d.errors} + excluded.errors`,
        inputTokens: sql`${d.inputTokens} + excluded.input_tokens`,
        outputTokens: sql`${d.outputTokens} + excluded.output_tokens`,
        quantity: sql`${d.quantity} + excluded.quantity`,
        cost: sql`${d.cost} + excluded.cost`,
        timedCalls: sql`${d.timedCalls} + excluded.timed_calls`,
        durationMsSum: sql`${d.durationMsSum} + excluded.duration_ms_sum`,
        durationMsMax: sql`greatest(${d.durationMsMax}, excluded.duration_ms_max)`,
        latencyHist: sql`usage_hist_add(${d.latencyHist}, excluded.latency_hist)`,
        tenantId: sql`coalesce(excluded.tenant_id, ${d.tenantId})`,
        currency: sql`excluded.currency`,
        updatedAt: sql`now()`,
      },
    });
}

/** The latency rollup upsert: ONE statement adding the batch's timing groups onto the rows already there. */
export function latencyUpsert(ex: Executor, rows: LatencyRow[]) {
  const l = t.latencyDaily;
  return ex
    .insert(l)
    .values(rows)
    .onConflictDoUpdate({
      target: [l.day, l.userId, l.scope, l.name],
      set: {
        samples: sql`${l.samples} + excluded.samples`,
        errors: sql`${l.errors} + excluded.errors`,
        timed: sql`${l.timed} + excluded.timed`,
        durationMsSum: sql`${l.durationMsSum} + excluded.duration_ms_sum`,
        durationMsMax: sql`greatest(${l.durationMsMax}, excluded.duration_ms_max)`,
        latencyHist: sql`usage_hist_add(${l.latencyHist}, excluded.latency_hist)`,
        updatedAt: sql`now()`,
      },
    });
}

/** The free-quota running totals per model (src/lib/ai/usage.ts), one upsert per batch. */
export function totalsUpsert(ex: Executor, totals: ModelTotal[]) {
  return ex
    .insert(t.modelUsage)
    .values(totals)
    .onConflictDoUpdate({
      target: t.modelUsage.model,
      set: {
        inputTokens: sql`${t.modelUsage.inputTokens} + excluded.input_tokens`,
        outputTokens: sql`${t.modelUsage.outputTokens} + excluded.output_tokens`,
        calls: sql`${t.modelUsage.calls} + excluded.calls`,
        updatedAt: sql`now()`,
      },
    });
}

/** Writes one batch; resolves to the number of debug-log rows written. */
async function writeBatch(batch: Row[]): Promise<number> {
  const calls = batch.filter((r): r is CallRow => !isTiming(r));
  const timings = batch.filter(isTiming).map((r) => r.timing);
  const plan = planWrite(calls, calls.length > 0 ? await pricesFor(calls) : new Map(), timings);
  if (state.writer) {
    await state.writer(plan);
    return plan.log.length;
  }
  await db.transaction(async (tx) => {
    if (plan.daily.length > 0) await dailyUpsert(tx, plan.daily);
    if (plan.totals.length > 0) await totalsUpsert(tx, plan.totals);
    if (plan.latency.length > 0) await latencyUpsert(tx, plan.latency);
    if (plan.log.length > 0) await tx.insert(t.aiUsageLog).values(plan.log);
  });
  return plan.log.length;
}

/**
 * Deletes debug-log rows older than USAGE_CALL_LOG_DAYS, in chunks (by the `at` index), at most once per
 * PURGE_EVERY_MS per process unless `force`. Never throws; resolves to the rows deleted.
 */
export function purgeCallLog(force = false): Promise<number> {
  if (state.purging) return state.purging;
  if (!force && Date.now() - state.purgedAt < PURGE_EVERY_MS) return Promise.resolve(0);
  state.purgedAt = Date.now();
  state.purging = (async () => {
    const l = t.aiUsageLog;
    const cutoff = new Date(Date.now() - callLogSettings().days * 86_400_000);
    let deleted = 0;
    try {
      for (let i = 0; i < PURGE_CHUNKS; i++) {
        const old = db.select({ id: l.id }).from(l).where(lt(l.at, cutoff)).limit(PURGE_CHUNK);
        const gone = await db.delete(l).where(inArray(l.id, old)).returning({ id: l.id });
        deleted += gone.length;
        if (gone.length < PURGE_CHUNK) break;
      }
    } catch (e) {
      console.warn(`usage log: purge failed (${errorMessage(e)})`);
    }
    return deleted;
  })().finally(() => {
    state.purging = null;
  });
  return state.purging;
}

/** The cached price list (payload.ai_models), reloaded after PRICES_TTL_MS; the test prices when set. */
async function loadPrices(): Promise<Map<string, Price>> {
  if (state.testPrices) return state.testPrices;
  if (!state.prices || Date.now() - state.pricesAt > PRICES_TTL_MS) {
    const rows = await db.select().from(aiModels);
    state.prices = new Map(rows.map((m) => [m.modelId, { input: m.inputPricePerMTok, output: m.outputPricePerMTok, currency: m.currency }]));
    state.pricesAt = Date.now();
  }
  return state.prices;
}

const ZERO_PRICE: Price = { input: 0, output: 0, currency: "USD" };

/** A model's price per 1M units from the queue's cached price list; zero when the catalogue does not have it yet. */
export async function priceOf(model: string): Promise<Price> {
  return (await loadPrices()).get(model) ?? ZERO_PRICE;
}

/** What a call costs at today's cached price, in the price's currency (USD for every seeded model). */
export async function costOf(call: { model: string; unit?: UsageUnit | null; quantity?: number | null; inputTokens?: number | null; outputTokens?: number | null }): Promise<number> {
  const c = costRow(call, await priceOf(call.model));
  return c.inputCost + c.outputCost;
}

/** The prices for a batch's models, from the cached catalogue; models it lacks are added at zero for an admin to price. */
async function pricesFor(batch: CallRow[]): Promise<Map<string, Price>> {
  const prices = await loadPrices();
  if (state.testPrices) return prices;
  const unknown = new Map<string, { provider: string; unit: UsageUnit }>();
  for (const r of batch) if (!prices.has(r.log.model)) unknown.set(r.log.model, { provider: r.provider, unit: r.log.unit ?? "tokens" });
  if (unknown.size > 0) {
    await db
      .insert(aiModels)
      // The unit the call measured, so an admin pricing it sees "per 1M seconds" rather than tokens.
      .values([...unknown].map(([modelId, { provider, unit }]) => ({ modelId, provider, unit, label: modelId })))
      .onConflictDoNothing();
    // Another process may have priced it already: read back what is stored rather than assuming zero.
    const stored = await db.select().from(aiModels).where(inArray(aiModels.modelId, [...unknown.keys()]));
    for (const m of stored) prices.set(m.modelId, { input: m.inputPricePerMTok, output: m.outputPricePerMTok, currency: m.currency });
  }
  return prices;
}

/** Forgets the cached prices, so a price an admin just saved applies to the next flush. */
export function invalidatePrices() {
  state.pricesAt = 0;
}

/** Counters for diagnostics and the verification script. */
export function usageQueueStats() {
  return { buffered: state.buffer.length, written: state.written, logged: state.logged, dropped: state.dropped, failures: state.failures };
}

/** Test seam: swap the database write for `writer` (null restores it). */
export function setUsageWriter(writer: State["writer"]) {
  state.writer = writer;
}

/** Test seam: cost rows with `prices` (model id → price per 1M units) instead of the catalogue (null restores it). */
export function setUsagePrices(prices: Record<string, Price> | null) {
  state.testPrices = prices ? new Map(Object.entries(prices)) : null;
}

/** A last flush when the process is asked to stop. Best effort: whatever the database does not take in time is lost. */
function hookExit() {
  if (state.exitHooked || typeof process === "undefined" || typeof process.on !== "function") return;
  state.exitHooked = true;
  let lastTry = 0;
  process.on("beforeExit", () => {
    // beforeExit fires again after the flush's own I/O; one try per second keeps a failing database from looping.
    if (state.buffer.length === 0 || Date.now() - lastTry < 1_000) return;
    lastTry = Date.now();
    void flushUsage();
  });
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
      const deadline = new Promise((r) => setTimeout(r, 3_000).unref?.());
      void Promise.race([flushUsage(), deadline]).finally(() => {
        // A listener stops Node's default exit; exit ourselves only when nobody else (Next's server) handles the signal.
        if (process.listenerCount(signal) === 0) process.exit(signal === "SIGINT" ? 130 : 143);
      });
    });
  }
}
