/**
 * Who a model call is for and which product flow it serves, carried implicitly through async code.
 *
 * A route that leads to model calls opens a usage request (`withUsageRequest`) with the user, their tenant and the
 * flow; every call made inside it, however deep (a tool inside the build chat, a background step of a capture), is
 * logged against that request without passing anything along. Inner code narrows the step ("blueprint", "extract")
 * or the flow (the build chat's build_app tool is app building, not chat) with `withUsageStep`.
 *
 * AsyncLocalStorage follows promises and callbacks started inside `run`, so streamed replies and work continuing
 * after the response is sent keep the context as long as they were started from within it.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { UsageFlow } from "@/lib/db/schema";

export type UsageContext = {
  /** Groups every call one user request made, so the request's total cost is a GROUP BY. */
  requestId: string;
  userId: string | null;
  tenantId: string | null;
  flow: UsageFlow;
  /** The step within the flow; calls made outside any step are logged under the flow's name. */
  step?: string;
};

/** Kept on globalThis so a dev hot reload of this module does not orphan requests already in flight. */
const g = globalThis as unknown as { usageStorage?: AsyncLocalStorage<UsageContext> };
const storage = (g.usageStorage ??= new AsyncLocalStorage<UsageContext>());

export function currentUsage(): UsageContext | undefined {
  return storage.getStore();
}

/** Opens a usage request for one user request: every model call inside `fn` is attributed to it. */
export function withUsageRequest<T>(init: { flow: UsageFlow; userId?: string | null; tenantId?: string | null; step?: string }, fn: () => T): T {
  return storage.run({ requestId: randomUUID(), userId: init.userId ?? null, tenantId: init.tenantId ?? null, flow: init.flow, step: init.step }, fn);
}

/**
 * Labels the calls inside `fn` with a step, and optionally re-files them under another flow. Inside a request the
 * request id, user and tenant are kept; outside one (a script, a call nobody opened a request for) a fresh request
 * is started with no user, so the call is still logged.
 */
export function withUsageStep<T>(step: string | ((current: string | undefined) => string), fn: () => T, flow?: UsageFlow): T {
  const parent = storage.getStore();
  const next = typeof step === "function" ? step(parent?.step) : step;
  const base: UsageContext = parent ?? { requestId: randomUUID(), userId: null, tenantId: null, flow: flow ?? "other" };
  return storage.run({ ...base, step: next, flow: flow ?? base.flow }, fn);
}

/**
 * Runs `fn` inside a context the caller built, with a fixed request id: the voice agent's conversation id, so every
 * call of one conversation (a Jev call inside askJev, which reads currentUsage()) is grouped under it. LiveKit's event
 * callbacks do not run inside any context the agent opened, so the agent wraps each call it starts with this.
 */
export function withUsageContext<T>(ctx: UsageContext, fn: () => T): T {
  return storage.run({ ...ctx }, fn);
}
