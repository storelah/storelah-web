/**
 * The generic part of the agent's RPC methods (agent/livekit/rpc.ts): checks, the readiness wait, the deadline, and
 * submit_text's once-per-capture reply. No database or session imports, so it is tested alone
 * (agent/tests/rpc-readiness.test.ts). See rpc.ts for the methods and the readiness rules.
 */
import { RpcError, type RpcInvocationData } from "@livekit/rtc-node";
import { z } from "zod";
import { RPC_NOT_READY, type IngestEvent, type RpcResponse } from "../contracts";
import { captureReplyOf, OncePerCapture, type SubmitTextPayload } from "../session/handoff";
import type { IngestAgent } from "../session/ingest-agent";
import type { PushToTalk } from "../session/push-to-talk";
import type { SessionState } from "../session/state";
import type { Readiness } from "./readiness";

/** LiveKit's RPC payload limit (15 KiB) for requests and responses. */
export const RPC_MAX_BYTES = 15 * 1024;
const HANDLER_TIMEOUT_MS = 8000;
/** The longest a call waits for the session to be ready. */
export const RPC_READY_WAIT_MS = 10_000;
/** Kept free of the caller's timeout after the readiness wait, so the handler still has time to answer. */
const AFTER_WAIT_MS = 2000;

/** What the handlers need: exists once the session has started. `ptt`: the push-to-talk control, capture_reply only. */
export type IngestDeps = { state: SessionState; agent: IngestAgent; ptt: PushToTalk | null };

export const ok = (event?: IngestEvent): RpcResponse => (event ? { ok: true, event } : { ok: true });
export const fail = (error: string): RpcResponse => ({ ok: false, error });

export function respond(res: RpcResponse): string {
  const json = JSON.stringify(res);
  if (Buffer.byteLength(json) <= RPC_MAX_BYTES) return json;
  // An event with a long text field could pass the limit; the page also receives it on ingest.events.
  return JSON.stringify(res.ok ? { ok: true } : { ok: false, error: res.error.slice(0, 500) });
}

export type Handler<T, D> = (args: T, deps: D, inv: RpcInvocationData) => Promise<RpcResponse>;

/**
 * One RPC method: identity, size and payload checks, then the readiness wait, then `handler` under a deadline. Generic
 * over the handlers' dependencies so it is tested without a session (agent/tests/rpc-readiness.test.ts).
 */
export function method<T, D>(ready: Readiness<D>, allowed: () => Set<string>, schema: z.ZodType<T>, handler: Handler<T, D>, opts: { readyWaitMs?: number } = {}) {
  return async (inv: RpcInvocationData): Promise<string> => {
    const arrived = Date.now();
    if (!allowed().has(inv.callerIdentity)) {
      console.warn(`[agent] rpc ${inv.method} refused from ${inv.callerIdentity}`);
      throw new RpcError(403, "Not allowed.");
    }
    if (Buffer.byteLength(inv.payload) > RPC_MAX_BYTES) return respond(fail("Payload too large."));
    let raw: unknown;
    try {
      // No payload (the push-to-talk methods): an empty object.
      raw = inv.payload.trim() === "" ? {} : JSON.parse(inv.payload);
    } catch {
      return respond(fail("Payload is not JSON."));
    }
    const parsed = schema.safeParse(raw);
    if (!parsed.success) return respond(fail(`Invalid payload: ${parsed.error.issues.map((i) => `${i.path.join(".") || "payload"} ${i.message}`).join("; ")}`));

    const waitMs = Math.max(0, Math.min(opts.readyWaitMs ?? RPC_READY_WAIT_MS, inv.responseTimeout - AFTER_WAIT_MS));
    const r = await ready.wait(waitMs);
    if (r.status === "failed") return respond(fail("The assistant could not start."));
    if (r.status === "timeout") {
      console.warn(`[agent] rpc ${inv.method} not ready after ${Date.now() - arrived} ms`);
      throw new RpcError(RPC_NOT_READY, "The assistant is still starting.");
    }
    const waited = Date.now() - arrived;
    if (waited > 50) console.log(`[agent] rpc ${inv.method} waited ${waited} ms for the session`);

    const deadline = Math.min(HANDLER_TIMEOUT_MS, Math.max(1000, inv.responseTimeout - 500 - waited));
    let timer: NodeJS.Timeout | undefined;
    try {
      const res = await Promise.race([
        handler(parsed.data, r.value, inv),
        new Promise<RpcResponse>((resolve) => {
          timer = setTimeout(() => resolve(fail("Timed out.")), deadline);
        }),
      ]);
      return respond(res);
    } catch (e) {
      console.warn(`[agent] rpc ${inv.method} failed: ${(e as Error).message}`);
      return respond(fail("Something went wrong."));
    } finally {
      clearTimeout(timer);
    }
  };
}

/** submit_text: a typed entry, or a handed-off capture replied to once per session (retries reuse the first result). */
export function submitTextHandler(captures = new OncePerCapture<RpcResponse>()): Handler<z.infer<typeof SubmitTextPayload>, IngestDeps> {
  return async (args, { agent }) => {
    const received = Date.now();
    // Not wrapped in exclusive here: submitText queues its processTurn itself, and the LLM reply must not hold the lock.
    const reply = captureReplyOf(args);
    if (reply) {
      const run = captures.run(reply.captureId, async () => {
        const res = await agent.replyToCapture(args.text, reply, received);
        return res.ok ? ok() : fail(res.error);
      });
      if (run.duplicate) console.log(`[agent] capture ${reply.captureId} already handled in this session: not answered again`);
      return run.result;
    }
    await agent.submitText(args.text);
    return ok();
  };
}


/** voice.turn_start / voice.turn_end: no payload (`{}` or nothing; anything else in it is ignored). */
export const TurnPayload = z.object({}).passthrough();

type PttLike = Pick<PushToTalk, "start" | "end">;
const NOT_PTT = "This session is not push-to-talk.";

/** voice.turn_start: the user holds the mic. Stops the agent's speech now, then listens. Idempotent. */
export function turnStartHandler(): Handler<z.infer<typeof TurnPayload>, { ptt: PttLike | null }> {
  return async (_args, { ptt }) => {
    if (!ptt) return fail(NOT_PTT);
    ptt.start();
    return ok();
  };
}

/** voice.turn_end: the user let go. Commits the held turn (routed like any spoken turn). Idempotent. */
export function turnEndHandler(): Handler<z.infer<typeof TurnPayload>, { ptt: PttLike | null }> {
  return async (_args, { ptt }) => {
    if (!ptt) return fail(NOT_PTT);
    ptt.end();
    return ok();
  };
}
