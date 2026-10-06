/** Kokoro (DeepInfra) adapter against a local fake of the OpenAI-compatible speech endpoint that streams PCM. */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { APIError, APIStatusError, initializeLogger, tts } from "@livekit/agents";
import { KokoroDeepInfraTTS, kokoroTTS } from "../speech/kokoro-deepinfra";

initializeLogger({ pretty: false, level: "fatal" });

const RATE = 24_000;
/** 0.1 s of PCM16 per sentence character-group, so lengths are predictable: samples = 2400 * input.length. */
const samplesFor = (text: string) => 2_400 * text.length;

type Seen = { auth?: string; body: { model: string; input: string; voice: string; response_format: string; speed: number } };
const seen: Seen[] = [];
let mode: "ok" | "slow" | "error" | "wav" | "dieAfterAudio" = "ok";
let server: http.Server;
let baseUrl = "";

before(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c: Buffer) => (raw += c.toString()));
    req.on("end", () => {
      const body = JSON.parse(raw) as Seen["body"];
      seen.push({ auth: req.headers.authorization, body });
      if (req.url !== "/v1/openai/audio/speech") return res.writeHead(404).end();
      if (mode === "error") return res.writeHead(401, { "Content-Type": "application/json" }).end('{"detail":"missing API key"}');
      const n = samplesFor(body.input);
      const pcm = Buffer.alloc(n * 2);
      // Sample value encodes the sentence length so order can be checked downstream.
      for (let i = 0; i < n; i++) pcm.writeInt16LE(body.input.length, i * 2);
      res.writeHead(200, { "Content-Type": "audio/pcm" });
      if (mode === "wav") res.write(wavHeader(n));
      // Odd-sized chunks with gaps: exercises re-framing across sample boundaries and incremental delivery.
      let off = 0;
      const step = 1_001;
      const delay = mode === "slow" ? 30 : 1;
      const tick = () => {
        if (res.destroyed) return;
        if (mode === "dieAfterAudio" && off > 0) return res.destroy();
        if (off >= pcm.length) return res.end();
        res.write(pcm.subarray(off, off + step));
        off += step;
        setTimeout(tick, delay);
      };
      tick();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/openai`;
});

after(() => {
  server.closeAllConnections();
  server.close();
});

function wavHeader(samples: number): Buffer {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + samples * 2, 4);
  h.write("WAVE", 8);
  h.write("fmt ", 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(samples * 2, 40);
  return h;
}

const make = () => new KokoroDeepInfraTTS({ apiKey: "test-key", baseUrl, model: "hexgrad/Kokoro-82M", voice: "af_heart" });

async function collect(stream: AsyncIterable<tts.SynthesizedAudio | typeof tts.SynthesizeStream.END_OF_STREAM>) {
  const frames: tts.SynthesizedAudio[] = [];
  let ended = false;
  for await (const ev of stream) {
    if (ev === tts.SynthesizeStream.END_OF_STREAM) {
      ended = true;
      break;
    }
    frames.push(ev);
  }
  return { frames, ended, samples: frames.reduce((n, f) => n + f.frame.samplesPerChannel, 0) };
}

test("synthesize sends the OpenAI speech request and yields 20 ms 24 kHz mono frames, last one final", async () => {
  mode = "ok";
  seen.length = 0;
  const t = make();
  const { frames, samples } = await collect(t.synthesize("Undone."));
  assert.equal(seen.length, 1);
  assert.equal(seen[0].auth, "Bearer test-key");
  assert.deepEqual(seen[0].body, { model: "hexgrad/Kokoro-82M", input: "Undone.", voice: "af_heart", response_format: "pcm", speed: 1 });
  assert.equal(samples, samplesFor("Undone."));
  for (const f of frames) {
    assert.equal(f.frame.sampleRate, RATE);
    assert.equal(f.frame.channels, 1);
  }
  assert.ok(frames.slice(0, -1).every((f) => f.frame.samplesPerChannel === RATE / 50 && !f.final));
  assert.equal(frames.at(-1)!.final, true);
  await t.close();
});

test("a WAV header in the body is stripped", async () => {
  mode = "wav";
  const t = make();
  const { frames, samples } = await collect(t.synthesize("Undone."));
  assert.equal(samples, samplesFor("Undone."));
  assert.ok(frames.every((f) => Array.from(f.frame.data).every((v) => v === "Undone.".length)));
  await t.close();
});

test("stream splits sentences, requests each one, and plays them in order", async () => {
  mode = "ok";
  seen.length = 0;
  const t = make();
  const s = t.stream();
  const a = "Saved twelve ringgit to Expenses.";
  const b = "Anything else for today?";
  s.pushText(`${a} ${b.slice(0, 10)}`);
  s.pushText(b.slice(10));
  s.endInput();
  const { frames, ended, samples } = await collect(s);
  assert.equal(ended, true);
  assert.deepEqual(
    seen.map((x) => x.body.input),
    [a, b],
  );
  assert.equal(samples, samplesFor(a) + samplesFor(b));
  // Every sample of sentence a precedes every sample of sentence b.
  const values = frames.flatMap((f) => Array.from(f.frame.data));
  const firstB = values.indexOf(b.length);
  assert.ok(firstB > 0 && values.slice(0, firstB).every((v) => v === a.length) && values.slice(firstB).every((v) => v === b.length));
  assert.equal(frames.filter((f) => f.final).length, 1);
  await t.close();
});

test("abort stops a synthesis quietly and drops the connection", async () => {
  mode = "slow";
  const t = make();
  const ac = new AbortController();
  const stream = t.synthesize("How much was it?", undefined, ac.signal);
  let count = 0;
  const started = Date.now();
  for await (const ev of stream) {
    void ev;
    if (++count === 2) ac.abort();
  }
  assert.ok(count < samplesFor("How much was it?") / (RATE / 50), "stopped early");
  assert.ok(Date.now() - started < 2_000);
  await t.close();
});

test("HTTP errors surface as non-retryable APIStatusError", async () => {
  mode = "error";
  const t = make();
  const stream = t.synthesize("Undone.", { maxRetry: 0, retryIntervalMs: 0, timeoutMs: 2_000 });
  const errors: unknown[] = [];
  t.on("error", (e: { error: unknown }) => errors.push(e.error));
  await collect(stream);
  const err = stream.error;
  assert.ok(err instanceof APIStatusError, String(err));
  assert.equal(err.statusCode, 401);
  assert.equal(err.retryable, false);
  await t.close();
});

test("a failure after audio was emitted is not retried", async () => {
  mode = "dieAfterAudio";
  seen.length = 0;
  const t = make();
  t.on("error", () => {});
  const stream = t.synthesize("Expenses or Groceries?", { maxRetry: 3, retryIntervalMs: 0, timeoutMs: 2_000 });
  await collect(stream);
  assert.equal(seen.length, 1, "one request only");
  assert.ok(stream.error instanceof APIError);
  await t.close();
});

test("kokoroTTS() takes explicit options without needing DEEPINFRA_API_KEY", async () => {
  const t = kokoroTTS({ apiKey: "k", baseUrl, model: "m", voice: "af_heart" });
  assert.equal(t.sampleRate, RATE);
  assert.equal(t.capabilities.streaming, true);
  await t.close();
});
