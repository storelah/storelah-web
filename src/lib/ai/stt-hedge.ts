/**
 * Hedged requests: the same request fired several times at once, the first useful answer kept and the rest aborted.
 *
 * Why (measured 2026-10-14, OpenRouter -> microsoft/mai-transcribe-2, which has one provider, Azure): one request
 * answers in 1.3-2 s when it is not queued, but its wait at the provider is wild (p50 3.9 s, p95 62 s over 52 real
 * requests), and identical requests sent together wait independently. The fastest of N at once: p50 1.96 s / p95 4.0 s
 * for 4, 1.6 s / 2.9 s for 5. Adding a request later (at 1-2 s) does much worse than sending them together, because the
 * delay is the queue the request lands in, not the request itself.
 *
 *   batch 1 (width requests) at 0 ─┬─ first useful answer ─▶ done, the others aborted
 *                                  ├─ nothing useful by batchAfterMs ─▶ batch 2 (batch 1 keeps running), and so on
 *                                  ├─ a batch failed outright (every request errored) ─▶ the next batch at once
 *                                  └─ deadlineMs, or maxFailedBatches batches failed outright ─▶ HedgeFailed
 *
 * "Useful" is the caller's call (speech-to-text: a 200 with text). A useless answer (an empty transcript) is kept: when
 * nothing better arrives by the time every request has ended, or by the next batch or the deadline, it is the answer
 * (a clip with no speech in it really is empty).
 *
 * Pure: the request is a function, so the timing rules are tested without a network (agent/tests/stt-hedge.test.ts).
 */

export type HedgeOptions = {
  /** Requests per batch. */
  width: number;
  /** A fresh batch when nothing useful has arrived this long after the last one started. */
  batchAfterMs: number;
  /** Give up this long after the start. */
  deadlineMs: number;
  /** At most this many batches. */
  maxBatches: number;
  /** Give up once this many batches have failed outright. */
  maxFailedBatches: number;
};

/** One request of the hedge, for the record (captures.decision.stt.attempts). Times are ms from the hedge's start. */
export type HedgeAttempt = {
  batch: number;
  index: number;
  startedAt: number;
  /** How long it ran, until it answered, failed or was aborted. */
  ms: number;
  outcome: "won" | "empty" | "error" | "aborted" | "unused";
  error?: string;
};

export type HedgeResult<T> = { value: T; attempts: HedgeAttempt[]; batches: number; ms: number };

export class HedgeFailed extends Error {
  constructor(
    message: string,
    readonly attempts: HedgeAttempt[],
    readonly batches: number,
    readonly timedOut: boolean,
  ) {
    super(message);
    this.name = "HedgeFailed";
  }
}

type Run<T> = (signal: AbortSignal, at: { batch: number; index: number }) => Promise<T>;

export function hedge<T>(run: Run<T>, useful: (value: T) => boolean, opts: HedgeOptions): Promise<HedgeResult<T>> {
  const t0 = Date.now();
  const now = () => Date.now() - t0;
  type Slot = { log: HedgeAttempt; ctl: AbortController; done: boolean };
  const slots: Slot[] = [];
  const failedIn = new Map<number, number>();
  let batches = 0;
  let failedBatches = 0;
  let fallback: { value: T; slot: Slot } | null = null;
  let lastError = "";
  let settled = false;

  return new Promise<HedgeResult<T>>((resolve, reject) => {
    let nextBatch: ReturnType<typeof setTimeout> | undefined;
    const deadline = setTimeout(() => end("deadline"), opts.deadlineMs);

    function stopAll(except?: Slot) {
      for (const s of slots) {
        if (s === except || s.done) continue;
        s.done = true;
        s.log.ms = now() - s.log.startedAt;
        s.log.outcome = "aborted";
        s.ctl.abort();
      }
    }

    function win(value: T, slot: Slot, outcome: "won" | "empty") {
      settled = true;
      clearTimeout(deadline);
      clearTimeout(nextBatch);
      slot.log.outcome = outcome;
      stopAll(slot);
      resolve({ value, attempts: slots.map((s) => s.log), batches, ms: now() });
    }

    /** No useful answer: the empty one if there is one, else fail. */
    function end(why: "deadline" | "failed") {
      if (settled) return;
      if (fallback) return win(fallback.value, fallback.slot, "empty");
      settled = true;
      clearTimeout(deadline);
      clearTimeout(nextBatch);
      stopAll();
      const attempts = slots.map((s) => s.log);
      const message =
        why === "deadline"
          ? `no answer within ${Math.round(opts.deadlineMs / 1000)} s (${slots.length} requests)${lastError ? `; last error: ${lastError}` : ""}`
          : `${failedBatches} batches failed (${slots.length} requests); last error: ${lastError}`;
      reject(new HedgeFailed(message, attempts, batches, why === "deadline"));
    }

    function launch() {
      if (settled) return;
      // A batch is due but an empty answer already came back: that is the answer (the clip is silent).
      if (fallback) return end("failed");
      if (batches >= opts.maxBatches) return;
      const batch = ++batches;
      clearTimeout(nextBatch);
      if (batches < opts.maxBatches) nextBatch = setTimeout(launch, opts.batchAfterMs);
      for (let index = 0; index < opts.width; index++) {
        const slot: Slot = { log: { batch, index, startedAt: now(), ms: 0, outcome: "unused" }, ctl: new AbortController(), done: false };
        slots.push(slot);
        Promise.resolve()
          .then(() => run(slot.ctl.signal, { batch, index }))
          .then(
            (value) => {
              if (slot.done) return;
              slot.done = true;
              slot.log.ms = now() - slot.log.startedAt;
              if (settled) return;
              if (useful(value)) return win(value, slot, "won");
              slot.log.outcome = "empty";
              fallback ??= { value, slot };
              // Every request has ended and this is the best there is.
              if (slots.every((s) => s.done)) end("failed");
            },
            (e: unknown) => {
              if (slot.done) return;
              slot.done = true;
              slot.log.ms = now() - slot.log.startedAt;
              slot.log.outcome = "error";
              slot.log.error = (e as Error)?.message?.slice(0, 200) ?? String(e);
              lastError = slot.log.error;
              if (settled) return;
              failedIn.set(batch, (failedIn.get(batch) ?? 0) + 1);
              if (failedIn.get(batch) === opts.width) {
                // This batch failed outright: give up, or the next batch now rather than at its time.
                failedBatches++;
                if (failedBatches >= opts.maxFailedBatches) return end("failed");
                if (batch === batches && batches < opts.maxBatches) return launch();
              }
              if (!slots.every((s) => s.done)) return;
              // Everything in flight has ended without a useful answer.
              if (fallback || batches >= opts.maxBatches) return end("failed");
              launch();
            },
          );
      }
    }

    launch();
  });
}
