/**
 * The consumption log's write path: an in-process buffer flushed to ai_usage_log in batches.
 *
 * A model call only pushes a plain object onto an array (`logModelCall`, synchronous, O(1), never throws), so logging
 * adds no latency to the call and cannot fail it. A timer flushes the buffer every FLUSH_MS, or at once when BATCH
 * rows are waiting, as ONE multi-row INSERT through the owner connection (the log is not tenant-scoped), in the same
 * transaction as the per-model running totals the free-quota picker reads (model_usage), so a retried batch is
 * never counted twice.
 *
 * Rows are costed at flush from an in-memory copy of payload.ai_models (the Payload admin's price list), reloaded every PRICES_TTL_MS. A model the
 * catalogue does not know is added to it with zero prices, so it shows up in /admin/models for an admin to price.
 *
 * When the database is unreachable a batch goes back to the front of the buffer and is retried with exponential
 * backoff, up to MAX_ATTEMPTS; the buffer is capped at MAX_BUFFER, dropping the oldest rows with a warning, so an
 * outage costs log rows, never memory or requests. Exit signals trigger a best-effort last flush. The state lives
 * on globalThis, so a dev hot reload keeps the buffer and does not start a second timer.
 */
import { inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { currentUsage, type UsageContext } from "./context";
import { fitPayload, type UsagePayload } from "./payload";
import { aiModels } from "@/lib/db/payload-tables";

const FLUSH_MS = 2_000;
const BATCH = 50;
const MAX_BUFFER = 5_000;
const MAX_ATTEMPTS = 5;
const MAX_BACKOFF_MS = 60_000;
const PRICES_TTL_MS = 60_000;

/** One model call as the call site knows it; who and which flow come from the usage context. */
export type ModelCall = {
  model: string;
  provider?: string;
  /** Overrides the context's step for this one call (e.g. "asr"). */
  step?: string;
  inputTokens?: number;
  outputTokens?: number;
  durationMs: number;
  error?: unknown;
  payload?: UsagePayload;
  /** The context captured when the model was created, used when the call itself runs outside any (a stream pulled later). */
  context?: UsageContext;
};

/** A buffered call: the log row before it is costed, plus what the flush needs that is not stored in it. */
type Row = { log: Omit<typeof t.aiUsageLog.$inferInsert, "inputCost" | "outputCost" | "currency">; provider: string; attempts: number };
type Price = { input: number; output: number; currency: string };

type State = {
  buffer: Row[];
  timer: ReturnType<typeof setTimeout> | null;
  flushing: Promise<void> | null;
  failures: number;
  dropped: number;
  written: number;
  prices: Map<string, Price> | null;
  pricesAt: number;
  exitHooked: boolean;
  /** Test seam: replaces the database write, to show a failing flush never reaches the caller. */
  writer: ((rows: (typeof t.aiUsageLog.$inferInsert)[]) => Promise<void>) | null;
};

const g = globalThis as unknown as { aiUsageQueue?: State };
const state: State = (g.aiUsageQueue ??= {
  buffer: [],
  timer: null,
  flushing: null,
  failures: 0,
  dropped: 0,
  written: 0,
  prices: null,
  pricesAt: 0,
  exitHooked: false,
  writer: null,
});

const nonNegInt = (n: number | undefined) => (Number.isFinite(n) && n! > 0 ? Math.round(n!) : 0);

function errorMessage(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  return msg.slice(0, 1_000);
}

/**
 * Logs one model call. Synchronous and exception-proof: whatever goes wrong here is swallowed, so the caller's
 * result is never affected.
 */
export function logModelCall(call: ModelCall): void {
  try {
    const ctx = currentUsage() ?? call.context;
    const flow = ctx?.flow ?? "other";
    pushRow({
      provider: call.provider ?? "dashscope",
      attempts: 0,
      log: {
        at: new Date(),
        requestId: ctx?.requestId ?? crypto.randomUUID(),
        userId: ctx?.userId ?? null,
        tenantId: ctx?.tenantId ?? null,
        flow,
        step: call.step ?? ctx?.step ?? flow,
        model: call.model,
        inputTokens: nonNegInt(call.inputTokens),
        outputTokens: nonNegInt(call.outputTokens),
        durationMs: Math.max(0, Math.round(call.durationMs)),
        status: call.error === undefined ? "ok" : "error",
        error: call.error === undefined ? null : errorMessage(call.error),
        payload: call.payload ? fitPayload(call.payload) : null,
      },
    });
  } catch (e) {
    console.warn("usage log: could not record a model call", e);
  }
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
  state.flushing = (async () => {
    try {
      while (state.buffer.length > 0) {
        const batch = state.buffer.splice(0, BATCH * 4);
        try {
          await writeBatch(batch);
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
    } catch (e) {
      console.warn("usage log: flush crashed", e);
    } finally {
      state.flushing = null;
    }
  })();
  return state.flushing;
}

async function writeBatch(batch: Row[]) {
  const prices = await pricesFor(batch);
  const rows = batch.map(({ log: r }) => {
    const p = prices.get(r.model) ?? { input: 0, output: 0, currency: "USD" };
    return { ...r, inputCost: ((r.inputTokens ?? 0) * p.input) / 1e6, outputCost: ((r.outputTokens ?? 0) * p.output) / 1e6, currency: p.currency };
  });
  if (state.writer) return state.writer(rows);

  // The running totals per model, summed here so the batch is one upsert, not one per call.
  const totals = new Map<string, { inputTokens: number; outputTokens: number; calls: number }>();
  for (const r of rows) {
    const tot = totals.get(r.model) ?? { inputTokens: 0, outputTokens: 0, calls: 0 };
    tot.inputTokens += r.inputTokens ?? 0;
    tot.outputTokens += r.outputTokens ?? 0;
    tot.calls += 1;
    totals.set(r.model, tot);
  }
  await db.transaction(async (tx) => {
    await tx.insert(t.aiUsageLog).values(rows);
    await tx
      .insert(t.modelUsage)
      .values([...totals].map(([model, tot]) => ({ model, ...tot })))
      .onConflictDoUpdate({
        target: t.modelUsage.model,
        set: {
          inputTokens: sql`${t.modelUsage.inputTokens} + excluded.input_tokens`,
          outputTokens: sql`${t.modelUsage.outputTokens} + excluded.output_tokens`,
          calls: sql`${t.modelUsage.calls} + excluded.calls`,
          updatedAt: sql`now()`,
        },
      });
  });
}

/** The prices for a batch's models, from the cached catalogue; models it lacks are added at zero for an admin to price. */
async function pricesFor(batch: Row[]): Promise<Map<string, Price>> {
  if (!state.prices || Date.now() - state.pricesAt > PRICES_TTL_MS) {
    const rows = await db.select().from(aiModels);
    state.prices = new Map(rows.map((m) => [m.modelId, { input: m.inputPricePerMTok, output: m.outputPricePerMTok, currency: m.currency }]));
    state.pricesAt = Date.now();
  }
  const prices = state.prices;
  const unknown = new Map<string, string>();
  for (const r of batch) if (!prices.has(r.log.model)) unknown.set(r.log.model, r.provider);
  if (unknown.size > 0) {
    await db
      .insert(aiModels)
      .values([...unknown].map(([modelId, provider]) => ({ modelId, provider, label: modelId })))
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
  return { buffered: state.buffer.length, written: state.written, dropped: state.dropped, failures: state.failures };
}

/** Test seam: swap the database write for `writer` (null restores it). */
export function setUsageWriter(writer: State["writer"]) {
  state.writer = writer;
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
