/**
 * Capture speech-to-text (src/lib/ai/asr.ts): the hedging policy (staggered hedges at hedgeAtMs, empty transcripts and
 * timeouts as failed attempts, at most maxCalls paid requests, internal failure codes only), the per-clip policy, the
 * key-term hint, the xAI-only model guard and the OpenRouter request body.
 * No network: fetch is replaced, and the policy is shrunk to tens of milliseconds.
 */
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL ??= "postgres://unused@127.0.0.1:1/unused";
const { flushUsage, setUsagePrices, setUsageWriter } = await import("@/lib/usage/queue");
const { audioSeconds, hedgedAttempts, keyterms, KEYTERM_LIMITS, STT_POLICY, SttFailedError, sttPolicyFor, transcribe } = await import("@/lib/ai/asr");

const policy = { attemptTimeoutMs: 120, hedgeAtMs: [40], maxCalls: 3 };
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
afterEach(async () => {
  globalThis.fetch = realFetch;
  setUsageWriter(async () => {});
  await flushUsage();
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

test("no answer by the first hedge time fires one hedge; the first answer wins and the other is aborted", async () => {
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
  }, { ...policy, hedgeAtMs: [1_000] });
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
  assert.deepEqual([...err.failures].sort(), ["empty", "error", "timeout"], "internal codes only, never the provider's text");
});

test("a second hedge fires when neither request has answered; all stay in flight and the first answer wins", async () => {
  const started: number[] = [];
  const t0 = Date.now();
  const out = await hedgedAttempts(async (signal, i) => {
    started.push(Date.now() - t0);
    await sleep(i === 2 ? 5 : 1_000, signal);
    return { text: `answer ${i}` };
  }, { attemptTimeoutMs: 500, hedgeAtMs: [30, 60], maxCalls: 3 });
  assert.equal(out.value.text, "answer 2");
  assert.deepEqual([out.attempts, out.hedged], [3, true]);
  assert.ok(started[2] >= 55 && started[2] < 400, "the third request went at the second hedge time, not after a timeout");
});

test("sttPolicyFor: a short clip gets the base policy, a long one more time (capped)", () => {
  assert.deepEqual(sttPolicyFor(0), STT_POLICY);
  const short = sttPolicyFor(3);
  assert.ok(short.attemptTimeoutMs <= 2_500 && short.hedgeAtMs[0] <= 1_200 && short.hedgeAtMs[1] <= 2_200);
  const long = sttPolicyFor(120);
  assert.ok(long.attemptTimeoutMs > 5_000 && long.attemptTimeoutMs <= 20_000);
  assert.ok(long.hedgeAtMs[0] < long.hedgeAtMs[1] && long.hedgeAtMs[1] < long.attemptTimeoutMs);
  assert.equal(long.maxCalls, 3);
});

test("audioSeconds: from the WAV header's byte rate, or the MP3 byte length", () => {
  const wav = Buffer.alloc(44 + 32_000 * 2);
  wav.write("RIFF", 0, "ascii");
  wav.write("WAVE", 8, "ascii");
  wav.writeUInt32LE(32_000, 28); // 16 kHz, 16-bit mono
  assert.equal(audioSeconds(wav, "audio/wav"), 2);
  assert.equal(audioSeconds(Buffer.alloc(48_000), "audio/mpeg"), 3);
  assert.equal(audioSeconds(Buffer.from("RIFF"), "audio/wav"), 0);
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

test("transcribe: a non-xAI OPENROUTER_STT_MODEL (a leftover MAI) is replaced by grok; three empty answers fail", async () => {
  process.env.OPENROUTER_STT_MODEL = "microsoft/mai-transcribe-2";
  const bodies = mockFetch(() => ({ status: 200, json: { text: "" } }));
  const err = await transcribe(Buffer.from("RIFF"), "audio/wav", ["Expenses"], policy).catch((e: unknown) => e);
  assert.ok(err instanceof SttFailedError);
  assert.deepEqual(err.failures, ["empty", "empty", "empty"]);
  assert.equal(bodies.length, 3);
  assert.ok(bodies.every((b) => b.model === "x-ai/grok-stt-1.0"));
});

test("transcribe: a provider error is kept as http_<status>, never its message", async () => {
  mockFetch(() => ({ status: 400, json: { error: { message: "Provider returned 400 secret detail", code: 400 } } }));
  const err = await transcribe(Buffer.from("RIFF"), "audio/wav", [], policy).catch((e: unknown) => e);
  assert.ok(err instanceof SttFailedError);
  assert.deepEqual(err.failures, ["http_400", "http_400", "http_400"]);
  assert.ok(!err.message.includes("secret detail"));
});

test("transcribe: a request aborted while its body is read is logged as an error, not as an empty answer", async () => {
  await flushUsage();
  const daily: { calls?: number | null; errors?: number | null }[] = [];
  setUsageWriter(async (w) => void daily.push(...w.daily));
  let n = 0;
  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const i = n++;
    const signal = init?.signal as AbortSignal;
    if (i === 1) return new Response(JSON.stringify({ text: "fast answer" }), { status: 200 });
    // Headers arrive at once; the body never does, until the hedge has won and this request is aborted.
    const body = new ReadableStream({
      start(c) {
        signal.addEventListener("abort", () => c.error(signal.reason));
      },
    });
    return new Response(body, { status: 200 });
  }) as typeof fetch;
  const r = await transcribe(Buffer.from("RIFF"), "audio/wav", [], { attemptTimeoutMs: 500, hedgeAtMs: [20], maxCalls: 3 });
  assert.equal(r.text, "fast answer");
  await sleep(20);
  await flushUsage();
  const calls = daily.reduce((a, d) => a + (d.calls ?? 0), 0);
  const errors = daily.reduce((a, d) => a + (d.errors ?? 0), 0);
  assert.deepEqual([n, calls, errors], [2, 2, 1], "the aborted loser is one logged error call");
});
