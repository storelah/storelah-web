/**
 * Capture speech-to-text (src/lib/ai/asr.ts): the hedging policy (one hedge after hedgeAfterMs, empty transcripts and
 * timeouts as failed attempts, at most maxCalls paid requests), the key-term hint and the OpenRouter request body.
 * No network: fetch is replaced, and the policy is shrunk to tens of milliseconds.
 */
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL ??= "postgres://unused@127.0.0.1:1/unused";
const { setUsagePrices, setUsageWriter } = await import("@/lib/usage/queue");
const { hedgedAttempts, keyterms, KEYTERM_LIMITS, SttFailedError, transcribe } = await import("@/lib/ai/asr");

const policy = { attemptTimeoutMs: 120, hedgeAfterMs: 40, maxCalls: 3 };
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((ok, no) => {
    const t = setTimeout(ok, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      no(signal.reason);
    });
  });

const realFetch = globalThis.fetch;
const ENV_NAMES = ["OPENROUTER_API_KEY", "OPENROUTER_STT_MODEL", "OPENROUTER_STT_KEYTERMS"] as const;
const saved = Object.fromEntries(ENV_NAMES.map((n) => [n, process.env[n]]));
beforeEach(() => {
  setUsagePrices({});
  setUsageWriter(async () => {});
  process.env.OPENROUTER_API_KEY = "test-key";
  delete process.env.OPENROUTER_STT_MODEL;
  delete process.env.OPENROUTER_STT_KEYTERMS;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const n of ENV_NAMES) {
    if (saved[n] === undefined) delete process.env[n];
    else process.env[n] = saved[n];
  }
});

test("a fast answer costs one request and no hedge", async () => {
  let calls = 0;
  const out = await hedgedAttempts(async () => {
    calls++;
    return { text: "nasi lemak five ringgit" };
  }, policy);
  assert.equal(out.value.text, "nasi lemak five ringgit");
  assert.deepEqual([out.attempts, out.hedged, calls], [1, false, 1]);
});

test("no answer by hedgeAfterMs fires one hedge; the first answer wins and the other is aborted", async () => {
  const signals: AbortSignal[] = [];
  const out = await hedgedAttempts(async (signal, i) => {
    signals.push(signal);
    await sleep(i === 0 ? 100 : 10, signal);
    return { text: `answer ${i}` };
  }, policy);
  assert.equal(out.value.text, "answer 1");
  assert.deepEqual([out.attempts, out.hedged], [2, true]);
  assert.equal(signals[0].aborted, true, "the slow first request is aborted");
});

test("an empty transcript is a failed attempt and is replaced at once", async () => {
  const texts = ["", "  ", "saved five ringgit"];
  let i = 0;
  const out = await hedgedAttempts(async () => ({ text: texts[i++] }), policy);
  assert.equal(out.value.text, "saved five ringgit");
  assert.deepEqual([out.attempts, out.hedged], [3, false]);
});

test("an attempt that never answers times out, even when it ignores its signal", async () => {
  const started = Date.now();
  const out = await hedgedAttempts(async (_signal, i) => {
    if (i === 0) return new Promise<{ text: string }>(() => {});
    await sleep(100);
    return { text: "late but fine" };
  }, { ...policy, hedgeAfterMs: 1_000 });
  assert.equal(out.value.text, "late but fine");
  assert.deepEqual([out.attempts, out.hedged], [2, false]);
  assert.ok(Date.now() - started >= policy.attemptTimeoutMs, "the replacement started after the timeout");
});

test("never more than maxCalls requests; all failing rejects with SttFailedError", async () => {
  let calls = 0;
  const failures = [async () => ({ text: "" }), async () => Promise.reject(new Error("Provider returned 502")), (signal: AbortSignal) => sleep(10_000, signal).then(() => ({ text: "never" }))];
  const err = await hedgedAttempts(async (signal, i) => {
    calls++;
    return failures[i % failures.length](signal);
  }, policy).catch((e: unknown) => e);
  assert.ok(err instanceof SttFailedError);
  assert.equal(calls, 3);
  assert.equal(err.attempts, 3);
  assert.equal(err.failures.length, 3);
  assert.ok(err.failures.includes("empty transcript"));
  assert.ok(err.failures.some((f) => /timed out/.test(f)));
});

test("keyterms: trimmed, deduplicated, over-long names dropped, at most 100", () => {
  const long = "x".repeat(KEYTERM_LIMITS.maxChars + 1);
  assert.deepEqual(keyterms(["  Work  Tasks ", "work tasks", "", long, "Expenses"]), ["Work Tasks", "Expenses"]);
  assert.equal(keyterms(Array.from({ length: 150 }, (_, i) => `t${i}`)).length, KEYTERM_LIMITS.maxTerms);
});

type Body = { model: string; input_audio: { format: string }; response_format: string; prompt?: unknown; provider?: { options: Record<string, { keyterm: string[] }> } };

function mockFetch(reply: (body: Body, n: number) => { status: number; json: unknown }) {
  const bodies: Body[] = [];
  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Body;
    bodies.push(body);
    const r = reply(body, bodies.length - 1);
    return new Response(JSON.stringify(r.json), { status: r.status, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  return bodies;
}

test("transcribe: grok-stt-1.0 by default, no hint and no prompt field unless OPENROUTER_STT_KEYTERMS=true", async () => {
  const bodies = mockFetch(() => ({ status: 200, json: { text: " Nasi lemak five ringgit. ", language: "en", usage: { seconds: 2.4 } } }));
  const r = await transcribe(Buffer.from("RIFF"), "audio/wav", ["Expenses", "Groceries"], policy);
  assert.equal(r.text, "Nasi lemak five ringgit.");
  assert.deepEqual([r.model, r.route, r.attempts, r.hedged, r.keyterms, r.language], ["x-ai/grok-stt-1.0", "openrouter", 1, false, 0, "en"]);
  assert.equal(bodies[0].model, "x-ai/grok-stt-1.0");
  assert.equal(bodies[0].input_audio.format, "wav");
  assert.equal(bodies[0].response_format, "verbose_json");
  assert.equal(bodies[0].prompt, undefined);
  assert.equal(bodies[0].provider, undefined);
});

test("transcribe: with OPENROUTER_STT_KEYTERMS=true the names go as xAI key terms", async () => {
  process.env.OPENROUTER_STT_KEYTERMS = "true";
  const bodies = mockFetch(() => ({ status: 200, json: { text: "Save five ringgit nasi lemak today." } }));
  const r = await transcribe(Buffer.from("RIFF"), "audio/wav", ["Expenses", "Groceries"], policy);
  assert.equal(r.keyterms, 2);
  assert.deepEqual(bodies[0].provider, { options: { xai: { keyterm: ["Expenses", "Groceries"] } } });
});

test("transcribe: an empty answer to a hinted request drops the hint for the next attempt", async () => {
  process.env.OPENROUTER_STT_KEYTERMS = "true";
  const bodies = mockFetch((body) => ({ status: 200, json: { text: body.provider ? "" : "Nasi lemak five ringgit." } }));
  const r = await transcribe(Buffer.from("RIFF"), "audio/wav", ["Expenses", "Daily Spending"], policy);
  assert.equal(r.text, "Nasi lemak five ringgit.");
  assert.deepEqual([r.attempts, r.keyterms], [2, 0]);
  assert.ok(bodies[0].provider && !bodies[1].provider);
});

test("transcribe: a hint rejected with a 4xx is dropped for the next attempt", async () => {
  process.env.OPENROUTER_STT_KEYTERMS = "true";
  const bodies = mockFetch((body) => (body.provider ? { status: 400, json: { error: { message: "Provider returned 400", code: 400 } } } : { status: 200, json: { text: "nasi lemak" } }));
  const r = await transcribe(Buffer.from("RIFF"), "audio/wav", ["Expenses"], policy);
  assert.equal(r.text, "nasi lemak");
  assert.deepEqual([r.attempts, r.keyterms], [2, 0]);
  assert.ok(bodies[0].provider && !bodies[1].provider);
});

test("transcribe: a model other than xAI gets no hint; three empty answers fail", async () => {
  process.env.OPENROUTER_STT_KEYTERMS = "true";
  process.env.OPENROUTER_STT_MODEL = "openai/whisper-1";
  const bodies = mockFetch(() => ({ status: 200, json: { text: "" } }));
  const err = await transcribe(Buffer.from("RIFF"), "audio/wav", ["Expenses"], policy).catch((e: unknown) => e);
  assert.ok(err instanceof SttFailedError);
  assert.equal(bodies.length, 3);
  assert.ok(bodies.every((b) => b.provider === undefined && b.model === "openai/whisper-1"));
});
