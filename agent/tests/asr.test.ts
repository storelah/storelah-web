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
const { audioSeconds, fallbackPolicyFor, hedgedAttempts, keyterms, KEYTERM_LIMITS, STT_FALLBACK_DEFAULT, STT_POLICY, SttFailedError, sttFallbackModel, sttPolicyFor, transcribe } = await import("@/lib/ai/asr");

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
const ENV_NAMES = ["OPENROUTER_API_KEY", "OPENROUTER_STT_MODEL", "OPENROUTER_STT_KEYTERMS", "OPENROUTER_STT_FALLBACK_MODEL", "OPENROUTER_STT_HINT_GRACE_MS"] as const;
const saved = Object.fromEntries(ENV_NAMES.map((n) => [n, process.env[n]]));
beforeEach(() => {
  setUsagePrices({});
  setUsageWriter(async () => {});
  process.env.OPENROUTER_API_KEY = "test-key";
  delete process.env.OPENROUTER_STT_MODEL;
  delete process.env.OPENROUTER_STT_KEYTERMS;
  delete process.env.OPENROUTER_STT_FALLBACK_MODEL;
  delete process.env.OPENROUTER_STT_HINT_GRACE_MS;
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
  assert.equal(err.unheard, false, "one empty answer among provider failures is not the clip's fault");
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

test("sttPolicyFor: a short clip gets the base policy (two requests at once, one hedge), a long one more time (capped)", () => {
  assert.deepEqual(sttPolicyFor(0), STT_POLICY);
  const short = sttPolicyFor(3);
  assert.deepEqual([short.parallel, short.maxCalls, short.maxEmpty, short.hedgeAtMs.length], [2, 3, 2, 1]);
  assert.ok(short.attemptTimeoutMs <= 2_500 && short.hedgeAtMs[0] <= 1_100);
  const long = sttPolicyFor(120);
  assert.ok(long.attemptTimeoutMs > 5_000 && long.attemptTimeoutMs <= 20_000);
  assert.ok(long.hedgeAtMs[0] < long.attemptTimeoutMs);
  assert.equal(long.maxCalls, 3);
});

test("parallel: both requests go at once and the first answer wins; no hedge when one answers in time", async () => {
  const started: number[] = [];
  const signals: AbortSignal[] = [];
  const t0 = Date.now();
  const out = await hedgedAttempts(async (signal, i) => {
    started.push(Date.now() - t0);
    signals.push(signal);
    await sleep(i === 0 ? 100 : 10, signal);
    return { text: `answer ${i}` };
  }, { ...policy, parallel: 2 });
  assert.equal(out.value.text, "answer 1");
  assert.deepEqual([out.attempts, out.hedged], [2, false]);
  assert.ok(started[1] < 20, "the second request did not wait for a hedge time");
  assert.equal(signals[0].aborted, true, "the slower request is aborted");
});

test("parallel: a hedge still fires when neither of the two has answered", async () => {
  const out = await hedgedAttempts(async (signal, i) => {
    await sleep(i === 2 ? 5 : 1_000, signal);
    return { text: `answer ${i}` };
  }, { attemptTimeoutMs: 500, parallel: 2, hedgeAtMs: [30], maxCalls: 3 });
  assert.equal(out.value.text, "answer 2");
  assert.deepEqual([out.attempts, out.hedged], [3, true]);
});

test("maxEmpty: two empty answers fail the capture at once, without a third paid request", async () => {
  let calls = 0;
  const t0 = Date.now();
  const err = await hedgedAttempts(async (signal) => {
    calls++;
    await sleep(10, signal);
    return { text: "" };
  }, { attemptTimeoutMs: 500, parallel: 2, hedgeAtMs: [200], maxCalls: 3, maxEmpty: 2 }).catch((e: unknown) => e);
  assert.ok(err instanceof SttFailedError);
  assert.deepEqual(err.failures, ["empty", "empty"]);
  assert.equal(calls, 2);
  assert.ok(Date.now() - t0 < 150, "failed without waiting for the hedge or a timeout");
});

test("maxEmpty: one empty answer while the other request is out waits for that one", async () => {
  let calls = 0;
  const out = await hedgedAttempts(async (signal, i) => {
    calls++;
    await sleep(i === 0 ? 5 : 40, signal);
    return { text: i === 0 ? "" : "nasi lemak five ringgit" };
  }, { attemptTimeoutMs: 500, parallel: 2, hedgeAtMs: [200], maxCalls: 3, maxEmpty: 2 });
  assert.equal(out.value.text, "nasi lemak five ringgit");
  assert.equal(calls, 2, "the empty answer was not replaced while the other request was out");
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

test("audioSeconds: an iOS WAV (JUNK before fmt, FLLR before data) is read from its chunks", () => {
  const chunk = (id: string, body: Buffer) => {
    const head = Buffer.alloc(8);
    head.write(id, 0, "ascii");
    head.writeUInt32LE(body.length, 4);
    return Buffer.concat([head, body]);
  };
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(1, 0); // PCM
  fmt.writeUInt16LE(1, 2); // mono
  fmt.writeUInt32LE(16_000, 4);
  fmt.writeUInt32LE(32_000, 8); // byte rate
  fmt.writeUInt16LE(2, 12);
  fmt.writeUInt16LE(16, 14);
  const samples = Buffer.alloc(32_000 * 19);
  const body = Buffer.concat([
    Buffer.from("WAVE", "ascii"),
    chunk("JUNK", Buffer.alloc(28)),
    chunk("fmt ", fmt),
    chunk("FLLR", Buffer.alloc(4008)),
    chunk("data", samples),
  ]);
  const head = Buffer.alloc(8);
  head.write("RIFF", 0, "ascii");
  head.writeUInt32LE(body.length, 4);
  const wav = Buffer.concat([head, body]);
  assert.equal(wav.readUInt32LE(28), 0, "the canonical byte-rate offset holds nothing in this layout");
  assert.equal(audioSeconds(wav, "audio/wav"), 19);
  assert.equal(sttPolicyFor(audioSeconds(wav, "audio/wav")).attemptTimeoutMs, STT_POLICY.attemptTimeoutMs + 60 * 19);
  // A data size the recorder never patched (0) counts the bytes that are there.
  wav.writeUInt32LE(0, wav.length - samples.length - 4);
  assert.equal(audioSeconds(wav, "audio/wav"), 19);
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

test("transcribe: grok-stt-1.0 by default; no hint and no prompt field with OPENROUTER_STT_KEYTERMS=false", async () => {
  process.env.OPENROUTER_STT_KEYTERMS = "false";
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

test("transcribe: by default the terms go as xAI key terms on the first request", async () => {
  const bodies = mockFetch(() => ({ status: 200, json: { text: "Save five ringgit nasi lemak today." } }));
  const r = await transcribe(Buffer.from("RIFF"), "audio/wav", ["Expenses", "Groceries"], policy);
  assert.equal(r.keyterms, 2);
  assert.deepEqual(bodies[0].provider, { options: { xai: { keyterm: ["Expenses", "Groceries"] } } });
});

test("transcribe: with two requests at once only the first carries the hint, and its answer is preferred within the grace", async () => {
  const bodies: Body[] = [];
  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Body;
    bodies.push(body);
    // The plain request answers first; the hinted one 30 ms later, inside the grace.
    await sleep(body.provider ? 40 : 10, init?.signal as AbortSignal);
    return new Response(JSON.stringify({ text: body.provider ? "hinted answer" : "plain answer" }), { status: 200 });
  }) as typeof fetch;
  process.env.OPENROUTER_STT_HINT_GRACE_MS = "100";
  const r = await transcribe(Buffer.from("RIFF"), "audio/wav", ["Garden Log", "Seedlings"], { ...policy, parallel: 2, hedgeAtMs: [500] });
  assert.equal(r.text, "hinted answer");
  assert.equal(r.keyterms, 2);
  assert.deepEqual(bodies.map((b) => !!b.provider), [true, false]);
});

test("transcribe: a plain answer wins once the grace is over (or at once when the hinted request comes back empty)", async () => {
  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Body;
    await sleep(body.provider ? 300 : 10, init?.signal as AbortSignal);
    return new Response(JSON.stringify({ text: body.provider ? "hinted answer" : "plain answer" }), { status: 200 });
  }) as typeof fetch;
  process.env.OPENROUTER_STT_HINT_GRACE_MS = "30";
  const t0 = Date.now();
  const late = await transcribe(Buffer.from("RIFF"), "audio/wav", ["Garden Log"], { ...policy, attemptTimeoutMs: 1_000, parallel: 2, hedgeAtMs: [800] });
  assert.equal(late.text, "plain answer");
  assert.equal(late.keyterms, 0);
  assert.ok(Date.now() - t0 < 200, "waited the grace, not the hinted request");

  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Body;
    await sleep(body.provider ? 20 : 10, init?.signal as AbortSignal);
    return new Response(JSON.stringify({ text: body.provider ? "" : "plain answer" }), { status: 200 });
  }) as typeof fetch;
  process.env.OPENROUTER_STT_HINT_GRACE_MS = "500";
  const t1 = Date.now();
  const empty = await transcribe(Buffer.from("RIFF"), "audio/wav", ["Garden Log"], { ...policy, parallel: 2, hedgeAtMs: [800] });
  assert.equal(empty.text, "plain answer");
  assert.ok(Date.now() - t1 < 200, "an empty hinted answer releases the held plain one at once");
});

test("transcribe: an empty answer to a hinted request leaves the plain request to decide", async () => {
  const bodies = mockFetch((body) => ({ status: 200, json: { text: body.provider ? "" : "Nasi lemak five ringgit." } }));
  const r = await transcribe(Buffer.from("RIFF"), "audio/wav", ["Expenses", "Daily Spending"], policy);
  assert.equal(r.text, "Nasi lemak five ringgit.");
  assert.deepEqual([r.attempts, r.keyterms], [2, 0]);
  assert.ok(bodies[0].provider && !bodies[1].provider);
});

test("transcribe: a hint rejected with a 4xx is dropped for the next attempt", async () => {
  const bodies = mockFetch((body) => (body.provider ? { status: 400, json: { error: { message: "Provider returned 400", code: 400 } } } : { status: 200, json: { text: "nasi lemak" } }));
  const r = await transcribe(Buffer.from("RIFF"), "audio/wav", ["Expenses"], policy);
  assert.equal(r.text, "nasi lemak");
  assert.deepEqual([r.attempts, r.keyterms], [2, 0]);
  assert.ok(bodies[0].provider && !bodies[1].provider);
});

test("transcribe: a non-xAI OPENROUTER_STT_MODEL (a leftover MAI) is replaced by grok; maxEmpty (2) empty answers fail as unheard", async () => {
  process.env.OPENROUTER_STT_MODEL = "microsoft/mai-transcribe-2";
  process.env.OPENROUTER_STT_FALLBACK_MODEL = "off";
  const bodies = mockFetch(() => ({ status: 200, json: { text: "" } }));
  const err = await transcribe(Buffer.from("RIFF"), "audio/wav", [], { ...policy, maxEmpty: STT_POLICY.maxEmpty }).catch((e: unknown) => e);
  assert.ok(err instanceof SttFailedError);
  assert.deepEqual([err.failures, err.unheard], [["empty", "empty"], true]);
  assert.equal(bodies.length, 2);
  assert.ok(bodies.every((b) => b.model === "x-ai/grok-stt-1.0"));
});

test("transcribe: when grok hears nothing, one request goes to the fallback model, which is recorded", async () => {
  const bodies = mockFetch((body) => ({ status: 200, json: { text: body.model.startsWith("x-ai/") ? "" : "Planted three seedlings" } }));
  const r = await transcribe(Buffer.from("RIFF"), "audio/wav", [], { ...policy, maxEmpty: 2 });
  assert.equal(r.text, "Planted three seedlings");
  assert.deepEqual([r.model, r.fallbackFrom, r.primaryFailures, r.attempts], [STT_FALLBACK_DEFAULT, "x-ai/grok-stt-1.0", ["empty", "empty"], 3]);
  assert.deepEqual(bodies.map((b) => b.model), ["x-ai/grok-stt-1.0", "x-ai/grok-stt-1.0", STT_FALLBACK_DEFAULT]);
  assert.equal(bodies[2].provider, undefined, "the fallback gets no xAI hint");
});

test("transcribe: a fallback that hears nothing too keeps the capture unheard, with its own code", async () => {
  process.env.OPENROUTER_STT_FALLBACK_MODEL = "some/other-stt";
  mockFetch(() => ({ status: 200, json: { text: "" } }));
  const err = await transcribe(Buffer.from("RIFF"), "audio/wav", [], { ...policy, maxEmpty: 2 }).catch((e: unknown) => e);
  assert.ok(err instanceof SttFailedError);
  assert.deepEqual([err.failures, err.unheard], [["empty", "empty", "fallback_empty"], true]);
});

test("transcribe: no fallback for a provider failure (the job retries it), nor when it is turned off", async () => {
  const bodies = mockFetch(() => ({ status: 503, json: { error: "down" } }));
  const err = await transcribe(Buffer.from("RIFF"), "audio/wav", [], policy).catch((e: unknown) => e);
  assert.ok(err instanceof SttFailedError && !err.unheard);
  assert.ok(bodies.every((b) => b.model === "x-ai/grok-stt-1.0"));
  for (const off of ["off", "none", ""]) {
    process.env.OPENROUTER_STT_FALLBACK_MODEL = off;
    assert.equal(sttFallbackModel(), null, off);
  }
  delete process.env.OPENROUTER_STT_FALLBACK_MODEL;
  assert.equal(sttFallbackModel(), STT_FALLBACK_DEFAULT);
  assert.ok(fallbackPolicyFor(3).attemptTimeoutMs >= 8_000 && fallbackPolicyFor(3).maxCalls === 1);
});

test("hedgedAttempts: a held plain answer does not fire a hedge while it waits", async () => {
  let calls = 0;
  const out = await hedgedAttempts(
    async (signal, i) => {
      calls++;
      await sleep(i === 0 ? 200 : 5, signal);
      return { text: `answer ${i}` };
    },
    { attemptTimeoutMs: 500, parallel: 2, hedgeAtMs: [20], maxCalls: 3, preferGraceMs: 60 },
    (i) => i === 0,
  );
  assert.equal(out.value.text, "answer 1");
  assert.equal(calls, 2);
});

test("transcribe: a provider error is kept as http_<status>, never its message", async () => {
  mockFetch(() => ({ status: 400, json: { error: { message: "Provider returned 400 secret detail", code: 400 } } }));
  const err = await transcribe(Buffer.from("RIFF"), "audio/wav", [], policy).catch((e: unknown) => e);
  assert.ok(err instanceof SttFailedError);
  assert.deepEqual(err.failures, ["http_400", "http_400", "http_400"]);
  assert.equal(err.unheard, false, "a provider failure is retried by the capture job, not shown as unheard");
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
