/**
 * Retrying an RPC to the voice agent (src/components/voice/useVoiceRoom.ts). Pure: no livekit-client import, so it is
 * tested in agent/tests/rpc-readiness.test.ts.
 *
 * Which failures are retried (codes are livekit-client's RpcError.ErrorCode, plus the agent's own RPC_NOT_READY):
 *   UNSUPPORTED_METHOD (1400), RECIPIENT_NOT_FOUND (1401), RPC_NOT_READY (503)
 *       the handler never ran (an agent still starting, or one not in the room yet): always safe to send again
 *   CONNECTION_TIMEOUT (1501), RESPONSE_TIMEOUT (1502)
 *       the request may have reached the handler: only retried when the call is idempotent (a handed-off capture, which
 *       the agent answers once per capture_id whatever the number of calls)
 * Anything else (the agent's own `{ok: false}` answer, a refusal, a payload error) is final.
 *
 * Backoff: 250 ms, 500 ms, 1 s, then 2 s between attempts; it gives up once the next attempt would start more than
 * RETRY_BUDGET_MS after the first one.
 */

export const RPC_CODES = {
  UNSUPPORTED_METHOD: 1400,
  RECIPIENT_NOT_FOUND: 1401,
  CONNECTION_TIMEOUT: 1501,
  RESPONSE_TIMEOUT: 1502,
  /** The agent's own code: the session is still starting (agent/contracts.ts RPC_NOT_READY). */
  NOT_READY: 503,
} as const;

const NEVER_RAN: readonly number[] = [RPC_CODES.UNSUPPORTED_METHOD, RPC_CODES.RECIPIENT_NOT_FOUND, RPC_CODES.NOT_READY];
const MAYBE_RAN: readonly number[] = [RPC_CODES.CONNECTION_TIMEOUT, RPC_CODES.RESPONSE_TIMEOUT];

export const BACKOFF_MS: readonly number[] = [250, 500, 1000, 2000];
export const RETRY_BUDGET_MS = 10_000;

/** The RpcError code of a thrown value, or null when it is not an RPC error. */
export function rpcCodeOf(e: unknown): number | null {
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code === "number" ? code : null;
}

export function isRetryable(code: number | null, idempotent: boolean): boolean {
  if (code === null) return false;
  return NEVER_RAN.includes(code) || (idempotent && MAYBE_RAN.includes(code));
}

/** The wait before retry number `attempt` (1 = the first retry), or null to give up (`elapsedMs` since the first try). */
export function retryDelay(attempt: number, elapsedMs: number, budgetMs = RETRY_BUDGET_MS): number | null {
  if (attempt < 1) return 0;
  const delay = BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)];
  return elapsedMs + delay > budgetMs ? null : delay;
}

export type RetryOptions = {
  idempotent: boolean;
  budgetMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Stops retrying (e.g. the room was left): the last error is thrown. */
  cancelled?: () => boolean;
  onRetry?: (info: { attempt: number; code: number; delayMs: number }) => void;
};

/** Thrown when every attempt failed with a retryable error (or the budget ran out); `cause` is the last error. */
export class RpcUnreachableError extends Error {
  constructor(
    readonly attempts: number,
    cause: unknown,
  ) {
    super("Couldn't reach the assistant.", { cause });
    this.name = "RpcUnreachableError";
  }
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Runs `call`, retrying retryable RPC errors with backoff. Non-retryable errors are thrown as they are. */
export async function withRpcRetry<T>(call: () => Promise<T>, opts: RetryOptions): Promise<T> {
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? realSleep;
  const start = now();
  for (let attempt = 1; ; attempt++) {
    try {
      return await call();
    } catch (e) {
      const code = rpcCodeOf(e);
      if (!isRetryable(code, opts.idempotent)) throw e;
      const delay = opts.cancelled?.() ? null : retryDelay(attempt, now() - start, opts.budgetMs);
      if (delay === null) throw new RpcUnreachableError(attempt, e);
      opts.onRetry?.({ attempt, code: code as number, delayMs: delay });
      await sleep(delay);
      if (opts.cancelled?.()) throw new RpcUnreachableError(attempt, e);
    }
  }
}
