/**
 * RPC readiness and the capture hand-off's delivery: methods registered before the session exists wait for it, a
 * handed-off capture is answered once per session however often it is sent, the page's retry policy, and the dispatch
 * metadata (purpose → greeting). No LiveKit server, no database, no models.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { RpcError, type RpcInvocationData } from "@livekit/rtc-node";
import { z } from "zod";
import { RPC_NOT_READY, type RpcResponse } from "../contracts";
import { greetingFor, parseDispatchMetadata } from "../livekit/dispatch";
import { Readiness } from "../livekit/readiness";
import { method, submitTextHandler, type IngestDeps } from "../livekit/rpc-method";
import { OncePerCapture, SubmitTextPayload, type CaptureReply, type ReplyResult } from "../session/handoff";
import { GREETING } from "../speech/phrase-cache";
import { BACKOFF_MS, isRetryable, RETRY_BUDGET_MS, retryDelay, RPC_CODES, RpcUnreachableError, withRpcRetry } from "@/lib/audio/rpc-retry";

const USER = "user-1";
const CAPTURE = "11111111-2222-4333-8444-555555555555";
const OTHER_CAPTURE = "11111111-2222-4333-8444-666666666666";
const TENANT = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

const inv = (payload: unknown, over: Partial<RpcInvocationData> = {}): RpcInvocationData => ({
  requestId: "r1",
  callerIdentity: USER,
  payload: typeof payload === "string" ? payload : JSON.stringify(payload),
  responseTimeout: 15_000,
  method: "ingest.submit_text",
  ...over,
});
const allowed = () => new Set([USER]);
const Echo = z.object({ n: z.number() });
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// ---------- Readiness ----------

test("readiness: a waiter is released when the session becomes ready, with its value", async () => {
  const r = new Readiness<string>();
  assert.equal(r.ready, false);
  const waiting = r.wait(1000);
  r.resolve("deps");
  assert.deepEqual(await waiting, { status: "ready", value: "deps" });
  assert.equal(r.ready, true);
  assert.ok(r.readyAt !== null);
  // Already ready: answered at once, even with no wait.
  assert.deepEqual(await r.wait(0), { status: "ready", value: "deps" });
});

test("readiness: times out, and reports a failed start", async () => {
  const r = new Readiness<string>();
  assert.deepEqual(await r.wait(20), { status: "timeout" });
  assert.deepEqual(await r.wait(0), { status: "timeout" });
  const waiting = r.wait(1000);
  r.fail(new Error("boom"));
  const res = await waiting;
  assert.equal(res.status, "failed");
  r.resolve("late");
  assert.equal(r.ready, false, "a failed start stays failed");
});

// ---------- Methods registered before the session ----------

test("a call made before the session is ready waits for it, then runs", async () => {
  const ready = new Readiness<{ tag: string }>();
  const seen: string[] = [];
  const handle = method(ready, allowed, Echo, async ({ n }, deps) => {
    seen.push(`${deps.tag}:${n}`);
    return { ok: true };
  });
  const pending = handle(inv({ n: 1 }));
  await tick(30);
  assert.deepEqual(seen, [], "the handler must not run before readiness");
  ready.resolve({ tag: "session" });
  assert.equal(await pending, JSON.stringify({ ok: true }));
  assert.deepEqual(seen, ["session:1"]);
});

test("a call that waits too long fails with RPC_NOT_READY (retryable), never UNSUPPORTED_METHOD", async () => {
  const ready = new Readiness<object>();
  const handle = method(ready, allowed, Echo, async () => ({ ok: true }), { readyWaitMs: 20 });
  await assert.rejects(handle(inv({ n: 1 })), (e: unknown) => e instanceof RpcError && e.code === RPC_NOT_READY);
  assert.equal(isRetryable(RPC_NOT_READY, false), true, "the page retries it");
  // The wait never runs past the caller's own timeout (minus the time left for the handler).
  const t0 = Date.now();
  const short = method(ready, allowed, Echo, async () => ({ ok: true }));
  await assert.rejects(short(inv({ n: 1 }, { responseTimeout: 2050 })));
  assert.ok(Date.now() - t0 < 1000, "waited for the caller's timeout less the handler's share");
});

test("identity, size and payload checks answer before the readiness wait", async () => {
  const ready = new Readiness<object>();
  let ran = false;
  const handle = method(ready, allowed, Echo, async () => {
    ran = true;
    return { ok: true };
  });
  await assert.rejects(handle(inv({ n: 1 }, { callerIdentity: "intruder" })), (e: unknown) => e instanceof RpcError && e.code === 403);
  assert.deepEqual(JSON.parse(await handle(inv("not json"))), { ok: false, error: "Payload is not JSON." });
  assert.equal(JSON.parse(await handle(inv({ n: "x" }))).ok, false);
  assert.deepEqual(JSON.parse(await handle(inv("x".repeat(16 * 1024)))), { ok: false, error: "Payload too large." });
  assert.equal(ran, false);
});

test("a session that failed to start answers a clear error", async () => {
  const ready = new Readiness<object>();
  ready.fail(new Error("schema load failed"));
  const handle = method(ready, allowed, Echo, async () => ({ ok: true }));
  assert.deepEqual(JSON.parse(await handle(inv({ n: 1 }))), { ok: false, error: "The assistant could not start." });
});

// ---------- One reply per capture ----------

function fakeAgent(result: ReplyResult = { ok: true, route: "llm", ack: "Let me check." }, delayMs = 20) {
  const calls: { text: string; reply: CaptureReply }[] = [];
  const typed: string[] = [];
  const agent = {
    async replyToCapture(text: string, reply: CaptureReply): Promise<ReplyResult> {
      calls.push({ text, reply });
      await tick(delayMs);
      return result;
    },
    async submitText(text: string) {
      typed.push(text);
      return { turnId: "t1", outcome: { kind: "stop", say: null } };
    },
  };
  return { calls, typed, deps: { agent, state: {} } as unknown as IngestDeps };
}

test("the same capture sent twice (a retry) is answered once; both calls get the result", async () => {
  const f = fakeAgent();
  const ready = new Readiness<IngestDeps>();
  ready.resolve(f.deps);
  const h = method(ready, allowed, SubmitTextPayload, submitTextHandler());
  const payload = { text: "how much did I spend", capture_id: CAPTURE, intent: "query" };
  const [a, b] = await Promise.all([h(inv(payload)), h(inv(payload))]);
  assert.equal(f.calls.length, 1, "replied to once");
  assert.equal(a, JSON.stringify({ ok: true }));
  assert.equal(b, a);
  // Later, after it finished: still not answered again.
  assert.equal(await h(inv(payload)), a);
  assert.equal(f.calls.length, 1);
  // Another capture is its own reply; typed text (no capture_id) is never deduplicated.
  await h(inv({ ...payload, capture_id: OTHER_CAPTURE }));
  assert.equal(f.calls.length, 2);
  await h(inv({ text: "petrol 40" }));
  await h(inv({ text: "petrol 40" }));
  assert.deepEqual(f.typed, ["petrol 40", "petrol 40"]);
});

test("a capture the agent refused is not run again either (no such capture)", async () => {
  const f = fakeAgent({ ok: false, error: "No such capture." }, 0);
  const ready = new Readiness<IngestDeps>();
  ready.resolve(f.deps);
  const h = method(ready, allowed, SubmitTextPayload, submitTextHandler());
  const payload = { text: "hello", capture_id: CAPTURE };
  assert.deepEqual(JSON.parse(await h(inv(payload))), { ok: false, error: "No such capture." });
  assert.deepEqual(JSON.parse(await h(inv(payload))), { ok: false, error: "No such capture." });
  assert.equal(f.calls.length, 1);
});

test("OncePerCapture: a run that throws is forgotten (a retry runs again); the oldest entries are dropped", async () => {
  const once = new OncePerCapture<RpcResponse>(2);
  let n = 0;
  const boom = once.run("a", async () => {
    n += 1;
    throw new Error("db down");
  });
  await assert.rejects(boom.result);
  await tick();
  assert.equal(once.has("a"), false);
  const again = once.run("a", async () => {
    n += 1;
    return { ok: true };
  });
  assert.equal(again.duplicate, false);
  await again.result;
  assert.equal(n, 2);
  once.run("b", async () => ({ ok: true }));
  once.run("c", async () => ({ ok: true }));
  assert.equal(once.has("a"), false, "evicted past max");
  assert.equal(once.has("c"), true);
  // A synchronous throw is a rejection too.
  const sync = once.run("d", () => {
    throw new Error("sync");
  });
  await assert.rejects(sync.result);
});

// ---------- The page's retry policy ----------

test("retry: which RPC errors are retried", () => {
  for (const code of [RPC_CODES.UNSUPPORTED_METHOD, RPC_CODES.RECIPIENT_NOT_FOUND, RPC_CODES.NOT_READY]) {
    assert.equal(isRetryable(code, false), true, `${code} never ran: always retried`);
    assert.equal(isRetryable(code, true), true);
  }
  for (const code of [RPC_CODES.CONNECTION_TIMEOUT, RPC_CODES.RESPONSE_TIMEOUT]) {
    assert.equal(isRetryable(code, true), true, `${code}: retried for an idempotent hand-off`);
    assert.equal(isRetryable(code, false), false, `${code}: may have run, not retried otherwise`);
  }
  for (const code of [1500, 1402, 1403, 1503, 403]) assert.equal(isRetryable(code, true), false, `${code} is final`);
  assert.equal(isRetryable(null, true), false, "not an RPC error");
});

test("retry: backoff 250 ms → 2 s, giving up past the budget", () => {
  assert.deepEqual(BACKOFF_MS, [250, 500, 1000, 2000]);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((a) => retryDelay(a, 0)), [250, 500, 1000, 2000, 2000, 2000]);
  assert.equal(retryDelay(4, RETRY_BUDGET_MS - 2000), 2000, "exactly at the budget still retries");
  assert.equal(retryDelay(4, RETRY_BUDGET_MS - 1999), null);
  assert.equal(RETRY_BUDGET_MS, 10_000);
});

function fakeClock() {
  let t = 0;
  const slept: number[] = [];
  return { now: () => t, sleep: async (ms: number) => void (slept.push(ms), (t += ms)), slept, advance: (ms: number) => (t += ms) };
}

test("retry: an early UNSUPPORTED_METHOD is retried until the agent answers", async () => {
  const c = fakeClock();
  let n = 0;
  const res = await withRpcRetry(
    async () => {
      n += 1;
      if (n < 3) throw Object.assign(new Error("Method not supported at destination"), { code: 1400 });
      return "answer";
    },
    { idempotent: true, now: c.now, sleep: c.sleep },
  );
  assert.equal(res, "answer");
  assert.deepEqual(c.slept, [250, 500]);
});

test("retry: gives up within the budget with RpcUnreachableError; final errors pass through at once", async () => {
  const c = fakeClock();
  let n = 0;
  await assert.rejects(
    withRpcRetry(
      async () => {
        n += 1;
        c.advance(100);
        throw Object.assign(new Error("Response timeout"), { code: 1502 });
      },
      { idempotent: true, now: c.now, sleep: c.sleep },
    ),
    (e: unknown) => e instanceof RpcUnreachableError && e.message === "Couldn't reach the assistant.",
  );
  assert.ok(c.now() <= RETRY_BUDGET_MS + 100, `stopped at ${c.now()} ms`);
  assert.ok(n >= 5);

  let m = 0;
  await assert.rejects(
    withRpcRetry(
      async () => {
        m += 1;
        throw Object.assign(new Error("Response timeout"), { code: 1502 });
      },
      { idempotent: false, now: c.now, sleep: c.sleep },
    ),
    /Response timeout/,
  );
  assert.equal(m, 1, "a non-idempotent call is not retried after a timeout");

  let k = 0;
  await assert.rejects(
    withRpcRetry(
      async () => {
        k += 1;
        throw new Error("No such capture.");
      },
      { idempotent: true, now: c.now, sleep: c.sleep },
    ),
    /No such capture/,
  );
  assert.equal(k, 1);
});

test("retry: stops when cancelled (the room was left)", async () => {
  const c = fakeClock();
  let left = false;
  let n = 0;
  await assert.rejects(
    withRpcRetry(
      async () => {
        n += 1;
        left = true;
        throw Object.assign(new Error("x"), { code: 1401 });
      },
      { idempotent: true, now: c.now, sleep: c.sleep, cancelled: () => left },
    ),
    RpcUnreachableError,
  );
  assert.equal(n, 1);
});

// ---------- Dispatch metadata and the greeting ----------

test("dispatch metadata: tenant and user required, purpose defaults to voice", () => {
  assert.deepEqual(parseDispatchMetadata(JSON.stringify({ tenantId: TENANT, userId: USER })), { tenantId: TENANT, userId: USER, purpose: "voice" });
  assert.deepEqual(parseDispatchMetadata(JSON.stringify({ tenantId: TENANT, userId: USER, purpose: "capture_reply" })), { tenantId: TENANT, userId: USER, purpose: "capture_reply" });
  assert.equal(parseDispatchMetadata(JSON.stringify({ tenantId: TENANT, userId: USER, purpose: "nonsense" }))?.purpose, "voice");
  assert.equal(parseDispatchMetadata(JSON.stringify({ tenantId: "not-a-uuid", userId: USER })), null);
  assert.equal(parseDispatchMetadata(JSON.stringify({ tenantId: TENANT, userId: "" })), null);
  assert.equal(parseDispatchMetadata(JSON.stringify({ tenantId: TENANT, userId: "x".repeat(201) })), null);
  assert.equal(parseDispatchMetadata(""), null);
  assert.equal(parseDispatchMetadata(undefined), null);
  assert.equal(parseDispatchMetadata("null"), null);
  assert.equal(parseDispatchMetadata("{bad json"), null);
});

test("greeting: Ready. for the /voice page, nothing for a capture-reply channel", () => {
  assert.equal(GREETING, "Ready.");
  assert.equal(greetingFor("voice"), "Ready.");
  assert.equal(greetingFor(undefined), "Ready.", "older tokens without a purpose");
  assert.equal(greetingFor("capture_reply"), null);
});
