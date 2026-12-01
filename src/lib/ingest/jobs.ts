/**
 * Background capture jobs: the part of "send an entry and walk away" that runs on the server.
 *
 *   POST /api/capture ─▶ accept(): one `captures` row, status "processing" (audio stored meanwhile) ─▶ 202 to the browser
 *                        └▶ schedule(): an in-process queue, CONCURRENCY at a time ─▶ claim ─▶ process ─▶ saved | failed
 *   boot / every CAPTURE_JOB_SWEEP_MS ─▶ resume(): "processing" rows nobody has touched for STALE_MS (a crash, a deploy) are claimed
 *                            again, or failed once they have used MAX_ATTEMPTS
 *
 * The browser is never part of the work: a closed tab, a killed browser or a dropped connection cannot cancel it,
 * because nothing here is tied to the request (the route hands the job to `after()` only so a graceful shutdown waits
 * for it). The row is the job: whatever happens to this process, the work can be found and done again.
 *
 * Claiming is optimistic: `claim(id, expectedAttempts)` bumps `attempts` and `updated_at` only when `attempts` still
 * equals what the claimer last saw, so two sweeps (two instances booting at once) or a sweep and a live job never both
 * start the same attempt. A job that throws is retried in place with backoff until MAX_ATTEMPTS, then failed with the
 * reason. (A capture the pipeline could not file — nothing heard, no app matched — is not an error: it is a finished
 * "failed" capture written by the pipeline itself.)
 *
 * Limits of this in-process queue (no worker service; by design for now, see todo-for-scaling.md):
 *  - Capacity is per process: CAPTURE_JOB_CONCURRENCY (4) jobs run at once, the rest wait in memory in arrival order.
 *    A burst beyond that queues behind the slow steps (speech-to-text, the LLM), so the wait shows as timings.queued.
 *  - The queue itself is memory: a restart, a deploy or a crash drops whatever was queued or running. Nothing is lost,
 *    since the row is the job, but it waits until a sweep finds it: up to CAPTURE_JOB_STALE_MS (3 min) after it was
 *    last claimed, plus up to CAPTURE_JOB_SWEEP_MS (1 min) between sweeps (CAPTURE_JOB_FIRST_SWEEP_MS, 5 s, after boot).
 *    A phone that sent an entry right before a deploy therefore sees it finish 3 to 4 minutes later.
 *  - "Untouched" means updated_at, which only a claim (and the outcome) bumps: an attempt that itself runs longer
 *    than CAPTURE_JOB_STALE_MS (a long clip on a slow provider, retries' backoff included) can be picked up by another
 *    instance's sweep while it still runs. The claim keeps the two from running the same attempt number, and the
 *    outcome's write is guarded on "processing", so the first to finish wins and the other's records roll back; keep
 *    STALE_MS well above the longest attempt (the STT timeout is capped at 20 s, the LLM's at its own timeout).
 *  - One sweep picks up at most CAPTURE_JOB_SWEEP_LIMIT (100) rows, oldest first; a larger backlog drains over sweeps.
 *  - Retries back off CAPTURE_JOB_RETRY_MS (2 s), doubling, inside the job's slot: a retrying job holds a slot while it
 *    sleeps.
 *  - Every instance sweeps every tenant (owner connection); two instances booting together race only on the claim.
 *
 * This module has no database or network imports: the store and the processing step are passed in, so the queue,
 * the claiming and the resume rules are tested in memory (agent/tests/capture-jobs.test.ts). The Postgres store and
 * the real processing step are in ./capture-jobs.ts.
 */
import { failureCode } from "./capture-log";

/** What the queue needs to know about a capture row. */
export type JobRow = {
  id: string;
  tenantId: string;
  kind: "voice" | "text";
  mediaKey: string | null;
  /** For a typed entry, the text itself (stored as the transcript at once). */
  transcript: string;
  appId: string | null;
  /** The entry it changes (a preview's "Change by voice"); null or absent for every other capture. */
  recordId?: string | null;
  /** The client makes and shows a spoken change the dock mic hears (captures.may_change); absent is false. */
  mayChange?: boolean;
  userId: string | null;
  clientKey: string | null;
  /** When it was recorded, as the client said (clamped by the route); null when it did not say. */
  recordedAt: Date | null;
  status: string;
  attempts: number;
  updatedAt: Date;
  /** When the entry was made (its recordedAt when the upload sent one, else when it was accepted): the pipeline dates it from this. */
  createdAt: Date;
};

/** A new capture as the route hands it over; `createdAt` defaults to now. */
export type NewJob = Omit<JobRow, "id" | "status" | "attempts" | "updatedAt" | "createdAt"> & { createdAt?: Date };

export interface CaptureStore {
  /** The row for this tenant's idempotency key, if one was already accepted. */
  findByClientKey(tenantId: string, clientKey: string): Promise<JobRow | null>;
  /** Inserts a "processing" row; when the (tenant, clientKey) pair exists already, returns that row and created=false. */
  insert(job: NewJob): Promise<{ row: JobRow; created: boolean }>;
  /** attempts += 1, updated_at = now, iff the row is still "processing" with `expectedAttempts`; the claimed row or null. */
  claim(id: string, expectedAttempts: number): Promise<JobRow | null>;
  /** "processing" rows last touched before `before`, oldest first. */
  findStale(before: Date, limit: number): Promise<JobRow[]>;
  /** Fails a row that is still "processing" at `attempts` (a newer claim wins). */
  fail(id: string, attempts: number, reason: string): Promise<void>;
}

/** The work for one claimed attempt. `extra` is whatever schedule() was given (the uploaded audio, the usage context). */
export type ProcessFn<X> = (row: JobRow, extra: X | undefined) => Promise<void>;

export type JobsOptions<X> = {
  store: CaptureStore;
  process: ProcessFn<X>;
  /** Jobs run at once in this process. */
  concurrency?: number;
  /** Attempts before a capture is failed for good. */
  maxAttempts?: number;
  /** A "processing" row untouched for this long is considered abandoned. */
  staleMs?: number;
  /** First retry delay after a thrown attempt; doubles each time. */
  retryDelayMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  log?: (message: string) => void;
};

export const DEFAULTS = { concurrency: 4, maxAttempts: 3, staleMs: 3 * 60_000, retryDelayMs: 2_000 } as const;

/**
 * Why a capture was given up on, as the Notifications page shows it. Never the raw error: a provider's or the database's message
 * can carry internals (hosts, model ids, request ids), so it stays in the server log (each failed attempt is logged).
 */
export function giveUpReason(attempts: number, interrupted = false): string {
  const tail = interrupted ? " Processing was interrupted." : "";
  return `This entry could not be processed after ${attempts} ${attempts === 1 ? "try" : "tries"}.${tail} Try recording or typing it again.`;
}

/**
 * A keyed promise queue: at most `concurrency` tasks run at once, the rest wait in order. Enqueuing a key that is
 * queued or running returns the same promise instead of running it twice.
 */
export function createQueue(concurrency: number) {
  const waiting: { key: string; run: () => Promise<void>; done: () => void }[] = [];
  const known = new Map<string, Promise<void>>();
  let running = 0;
  let idleWaiters: (() => void)[] = [];

  const pump = () => {
    while (running < concurrency && waiting.length > 0) {
      const next = waiting.shift()!;
      running++;
      void next
        .run()
        .catch(() => undefined)
        .finally(() => {
          running--;
          known.delete(next.key);
          next.done();
          pump();
          if (running === 0 && waiting.length === 0) {
            const w = idleWaiters;
            idleWaiters = [];
            w.forEach((f) => f());
          }
        });
    }
  };

  return {
    enqueue(key: string, run: () => Promise<void>): Promise<void> {
      const existing = known.get(key);
      if (existing) return existing;
      const promise = new Promise<void>((done) => waiting.push({ key, run, done }));
      known.set(key, promise);
      pump();
      return promise;
    },
    has: (key: string) => known.has(key),
    get running() {
      return running;
    },
    get waiting() {
      return waiting.length;
    },
    /** Resolves when nothing is queued or running (tests, shutdown). */
    idle(): Promise<void> {
      if (running === 0 && waiting.length === 0) return Promise.resolve();
      return new Promise((r) => idleWaiters.push(r));
    },
  };
}

export function createCaptureJobs<X = undefined>(opts: JobsOptions<X>) {
  const concurrency = opts.concurrency ?? DEFAULTS.concurrency;
  const maxAttempts = opts.maxAttempts ?? DEFAULTS.maxAttempts;
  const staleMs = opts.staleMs ?? DEFAULTS.staleMs;
  const retryDelayMs = opts.retryDelayMs ?? DEFAULTS.retryDelayMs;
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const log = opts.log ?? ((m: string) => console.warn(m));
  const { store } = opts;
  const queue = createQueue(concurrency);

  /** Claims and runs attempts of one capture until one finishes, someone else owns it, or it is out of attempts. */
  async function work(row: JobRow, extra: X | undefined) {
    let expected = row.attempts;
    let lastError: string | undefined;
    for (;;) {
      if (expected >= maxAttempts) {
        if (lastError) log(`capture ${row.id} given up after ${expected} attempts; last error: ${lastError}`);
        await store.fail(row.id, expected, giveUpReason(expected));
        return;
      }
      const claimed = await store.claim(row.id, expected);
      if (!claimed) return; // finished, failed, or claimed by another sweep or instance
      try {
        await opts.process(claimed, extra);
        return;
      } catch (e) {
        // A code, never the message: a failed query's message lists its bound values (transcripts, tenant ids).
        lastError = failureCode(e) ?? "error";
        log(`capture ${row.id} attempt ${claimed.attempts} failed: ${lastError}`);
        expected = claimed.attempts;
        if (expected < maxAttempts) await sleep(retryDelayMs * 2 ** (expected - 1));
      }
    }
  }

  /** Queues the work for a row; resolves when it is done (never rejects). Already queued or running: the same promise. */
  const schedule = (row: JobRow, extra?: X): Promise<void> => queue.enqueue(row.id, () => work(row, extra));

  return {
    queue,
    schedule,
    /**
     * Accepts a capture idempotently: the same (tenant, clientKey) returns the row already accepted, created=false.
     * The caller schedules it when created (and acknowledges the browser either way).
     */
    async accept(job: NewJob): Promise<{ row: JobRow; created: boolean }> {
      if (job.clientKey) {
        const existing = await store.findByClientKey(job.tenantId, job.clientKey);
        if (existing) return { row: existing, created: false };
      }
      return store.insert(job);
    },
    /**
     * Picks up abandoned captures: every "processing" row untouched for staleMs that is not already in this queue.
     * Rows out of attempts are failed; the rest are scheduled (their audio is read back from storage). Returns how
     * many were scheduled.
     */
    async resume(limit = 100): Promise<number> {
      const stale = await store.findStale(new Date(now() - staleMs), limit);
      let scheduled = 0;
      for (const row of stale) {
        if (queue.has(row.id)) continue;
        if (row.attempts >= maxAttempts) {
          await store.fail(row.id, row.attempts, giveUpReason(row.attempts, true));
          continue;
        }
        void schedule(row);
        scheduled++;
      }
      return scheduled;
    },
  };
}

export type CaptureJobs<X> = ReturnType<typeof createCaptureJobs<X>>;
