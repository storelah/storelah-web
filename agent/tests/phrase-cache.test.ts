/** Phrase cache: repeats are played from cache, misses reach the provider once, characters are counted. No network. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ReadableStream } from "node:stream/web";
import { setTimeout as sleep } from "node:timers/promises";
import { initializeLogger, shortuuid, tts, type APIConnectOptions } from "@livekit/agents";
import { AudioFrame } from "@livekit/rtc-node";
import { ttsRow } from "../observability/latency-report";
import { PcmLru, STARTUP_PHRASES, withPhraseCache } from "../speech/phrase-cache";

initializeLogger({ pretty: false, level: "fatal" });

const RATE = 16_000;
/** 20 ms frames at 16 kHz. */
const SAMPLES = RATE / 50;

/** Audio derived from the text, so a replay can be checked against what the provider produced. */
function framesFor(text: string): AudioFrame[] {
  return Array.from({ length: 3 }, (_, i) => new AudioFrame(new Int16Array(SAMPLES).fill(text.length * 10 + i), RATE, 1, SAMPLES));
}

class FakeChunked extends tts.ChunkedStream {
  label = "fake.ChunkedStream";
  protected async run(): Promise<void> {
    await sleep(5);
    const id = shortuuid();
    const frames = framesFor(this.inputText);
    frames.forEach((frame, i) => this.queue.put({ requestId: id, segmentId: id, frame, final: i === frames.length - 1 }));
  }
}

class FakeStream extends tts.SynthesizeStream {
  label = "fake.SynthesizeStream";
  constructor(private readonly owner: FakeTTS) {
    super(owner);
  }
  protected async run(): Promise<void> {
    let text = "";
    for await (const item of this.input) if (typeof item === "string") text += item;
    this.owner.streamed.push(text);
    const id = shortuuid();
    for (const frame of framesFor(text)) this.queue.put({ requestId: id, segmentId: id, frame, final: false });
    this.queue.put(FakeStream.END_OF_STREAM);
  }
}

class FakeTTS extends tts.TTS {
  label = "fake.TTS";
  synthesized: string[] = [];
  streamed: string[] = [];
  constructor() {
    super(RATE, 1, { streaming: true });
  }
  synthesize(text: string, connOptions?: APIConnectOptions, abortSignal?: AbortSignal): tts.ChunkedStream {
    this.synthesized.push(text);
    return new FakeChunked(text, this, connOptions, abortSignal);
  }
  stream(): tts.SynthesizeStream {
    return new FakeStream(this);
  }
}

async function collect(stream: AsyncIterable<tts.SynthesizedAudio | typeof tts.SynthesizeStream.END_OF_STREAM>): Promise<AudioFrame[]> {
  const out: AudioFrame[] = [];
  for await (const ev of stream) {
    if (ev === tts.SynthesizeStream.END_OF_STREAM) break;
    out.push(ev.frame);
  }
  return out;
}

const pcmOf = (frames: AudioFrame[]) => frames.flatMap((f) => Array.from(f.data));

/** What session.say(text) does: the default ttsNode opens stream(), the text arrives in one chunk, then input ends. */
function say(t: tts.TTS, text: string) {
  const s = t.stream();
  s.updateInputStream(
    new ReadableStream<string>({
      start(c) {
        c.enqueue(text);
        c.close();
      },
    }),
  );
  return collect(s);
}

test("synthesize: a repeated short phrase reaches the provider once and replays the same audio", async () => {
  const inner = new FakeTTS();
  const cached = withPhraseCache(inner, { dir: null });
  const first = await collect(cached.synthesize("How much was it?"));
  const second = await collect(cached.synthesize("How  much was it? "));
  assert.deepEqual(inner.synthesized, ["How much was it?"]);
  assert.deepEqual(pcmOf(second), pcmOf(first));
  assert.ok(second.every((f) => f.sampleRate === RATE && f.channels === 1));
  assert.deepEqual(cached.usage.take(), { chars: 16, cachedChars: 16 });
  assert.deepEqual(cached.usage.take(), { chars: 0, cachedChars: 0 }, "take() resets the per-turn counts");
  assert.equal(cached.usage.total.chars, 16);
});

test("stream: session.say of a short line is cached too (say goes through stream(), not synthesize())", async () => {
  const inner = new FakeTTS();
  const cached = withPhraseCache(inner, { dir: null });
  const a = await say(cached, "Undone.");
  const b = await say(cached, "Undone.");
  assert.equal(inner.synthesized.length, 1);
  assert.deepEqual(inner.streamed, []);
  assert.deepEqual(pcmOf(a), pcmOf(b));
  assert.ok(a.length > 0);
  assert.deepEqual(cached.usage.take(), { chars: 7, cachedChars: 7 });
});

test("stream: an LLM reply arriving token by token passes through to the provider's stream, every char counted", async () => {
  const inner = new FakeTTS();
  const cached = withPhraseCache(inner, { dir: null, holdMs: 20 });
  const s = cached.stream();
  const tokens = ["You ", "spent ", "40 ", "ringgit ", "today."];
  const frames = collect(s);
  for (const t of tokens) {
    s.pushText(t);
    await sleep(30);
  }
  s.endInput();
  assert.ok((await frames).length > 0);
  assert.deepEqual(inner.synthesized, []);
  assert.deepEqual(inner.streamed, [tokens.join("")]);
  assert.deepEqual(cached.usage.take(), { chars: tokens.join("").length, cachedChars: 0 });
});

test("stream: a long line said at once is not cached", async () => {
  const inner = new FakeTTS();
  const cached = withPhraseCache(inner, { dir: null });
  const long = "You spent 1,800 ringgit this month, most of it on food and transport.";
  await say(cached, long);
  await say(cached, long);
  assert.equal(inner.synthesized.length, 0);
  assert.equal(inner.streamed.length, 2);
  assert.deepEqual(cached.usage.take(), { chars: long.length * 2, cachedChars: 0 });
});

test("two requests for the same line at once pay for one synthesis", async () => {
  const inner = new FakeTTS();
  const cached = withPhraseCache(inner, { dir: null });
  const [a, b] = await Promise.all([say(cached, "Ready."), say(cached, "Ready.")]);
  assert.equal(inner.synthesized.length, 1);
  assert.deepEqual(pcmOf(a), pcmOf(b));
});

test("LRU: bounded by entries and bytes, least recently used goes first", () => {
  const pcm = (n: number) => new Int16Array(n);
  const byCount = new PcmLru(2, 1_000_000);
  byCount.set("a", pcm(10));
  byCount.set("b", pcm(10));
  byCount.get("a");
  byCount.set("c", pcm(10));
  assert.ok(byCount.get("a") && byCount.get("c"));
  assert.equal(byCount.get("b"), undefined);
  assert.equal(byCount.size, 2);

  const byBytes = new PcmLru(100, 100); // 50 samples
  byBytes.set("a", pcm(20));
  byBytes.set("b", pcm(20));
  byBytes.set("c", pcm(20));
  assert.equal(byBytes.get("a"), undefined);
  assert.ok(byBytes.bytes <= 100);
  byBytes.set("huge", pcm(1000));
  assert.equal(byBytes.get("huge"), undefined, "a phrase larger than the whole cache is not stored");
});

test("disk layer: a repeat is persisted and a new session (new process) plays it without the provider", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tts-cache-"));
  try {
    const first = withPhraseCache(new FakeTTS(), { dir });
    await say(first, "Saved 40 ringgit to Expenses.");
    assert.deepEqual(await readdir(dir), [], "a line heard once is not written to disk");
    await say(first, "Saved 40 ringgit to Expenses.");
    await sleep(50);
    assert.equal((await readdir(dir)).filter((f) => f.endsWith(".pcm")).length, 1);

    const inner = new FakeTTS();
    const next = withPhraseCache(inner, { dir });
    const frames = await say(next, "Saved 40 ringgit to Expenses.");
    assert.equal(inner.synthesized.length, 0);
    assert.ok(frames.length > 0);
    assert.deepEqual(next.usage.take(), { chars: 0, cachedChars: 29 });

    const otherVoice = new FakeTTS();
    await say(withPhraseCache(otherVoice, { dir, voiceKey: "another voice" }), "Saved 40 ringgit to Expenses.");
    assert.equal(otherVoice.synthesized.length, 1, "the voice is part of the key");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("prewarm: startup phrases are synthesised once, counted apart from turns, then served from disk", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tts-cache-"));
  try {
    assert.ok(STARTUP_PHRASES.includes("Ready.") && STARTUP_PHRASES.includes("How much was it?"));
    const inner = new FakeTTS();
    const a = withPhraseCache(inner, { dir });
    a.prewarm();
    await sleep(200);
    assert.equal(inner.synthesized.length, STARTUP_PHRASES.length);
    assert.equal(a.usage.total.prewarmChars, STARTUP_PHRASES.join("").length);
    assert.deepEqual(a.usage.take(), { chars: 0, cachedChars: 0 });
    await say(a, "Ready.");
    assert.deepEqual(a.usage.take(), { chars: 0, cachedChars: 6 });

    const inner2 = new FakeTTS();
    const b = withPhraseCache(inner2, { dir });
    b.prewarm();
    await sleep(100);
    await say(b, "Ready.");
    assert.equal(inner2.synthesized.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("latency report: billed chars, hit rate and cost per group", () => {
  const r = ttsRow([
    { tts_chars: 100, tts_cached_chars: 0 },
    { tts_chars: 0, tts_cached_chars: 100 },
    { tts_chars: null, tts_cached_chars: null },
  ]);
  assert.equal(r.n, 2);
  assert.equal(r.billed, 100);
  assert.equal(r.hitRate, 0.5);
  assert.ok(Math.abs(r.usd - 0.001) < 1e-9);
});
