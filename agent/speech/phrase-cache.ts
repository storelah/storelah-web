/**
 * A phrase cache in front of any LiveKit `tts.TTS`, plus the character counters the turn log reads.
 *
 * Why: server TTS is billed per character sent (Qwen realtime: $0.10 per 10K chars) and most of what the agent says is
 * a handful of fixed lines ("Ready.", "Undone.", "How much was it?") and confirmations that repeat ("Saved 12 ringgit
 * to Expenses."). Those are spoken from cached PCM after the first time; only a miss reaches the provider.
 *
 * Which path the session uses: `session.say(text)` and LLM replies BOTH go through `tts.stream()`, never
 * `synthesize()` (agents-js 1.9 `Agent.default.ttsNode` calls `stream()` + `updateInputStream`; only a non-streaming
 * provider gets a StreamAdapter, which then calls `synthesize()` per sentence). So the stream path is where the cache
 * has to work. A said line arrives as one text chunk followed at once by the end of input; an LLM reply arrives as
 * tokens spread over time. The stream holds its first text for at most `holdMs`: if the input ends (or flushes) with a
 * short text in that window, it is a whole known line and is served from the cache; otherwise everything is passed
 * through to the provider's own stream unchanged (the provider's sentence splitter waits for a full sentence anyway,
 * so the hold costs an LLM reply nothing audible).
 *
 * Layers: an in-memory LRU (bounded by entries and bytes) and, optionally, a directory of raw PCM files. The disk layer
 * is what makes the cache pay: the SDK runs every job in its own process, so a memory-only cache is empty at the start
 * of each session and "Ready." would be a miss every time. A line is written to disk only once it has been asked for
 * twice (or is one of the startup phrases), so one-off LLM answers do not pile up there. The key includes the
 * provider, model, voice and sample rate, so changing voice never replays the old voice.
 *
 * Counters: `usage` counts characters sent to the provider and characters served from cache, per turn (`take()`
 * reads and resets) and in total. Startup pre-synthesis is counted apart (`total.prewarmChars`), not against a turn,
 * but it is billed all the same, so the conversation's cost log (agent/usage/meter.ts) adds it. `total.audioMs` is
 * the audio handed to the session (cached or synthesised; prewarm excluded), for "seconds of speech per conversation".
 */
import { AudioByteStream, shortuuid, tts, type APIConnectOptions } from "@livekit/agents";
import { AudioFrame } from "@livekit/rtc-node";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ASK_MOVE_TABLE, ASK_NEW_VALUE, HANDOFF_ACKS, UNDONE, askField, askTable } from "../router/templates";

/** The greeting main.ts says at the start of every session. */
export const GREETING = "Ready.";

/** Lines the router speaks verbatim, taken from the templates so the cache and the router never drift apart. */
export const STARTUP_PHRASES: readonly string[] = [
  GREETING,
  UNDONE,
  ASK_MOVE_TABLE,
  ASK_NEW_VALUE,
  askField({ type: "currency", label: "" }),
  askField({ type: "date", label: "" }),
  askTable([]),
  // The acknowledgements of a handed-off web capture: the first audio the person hears after opening the voice reply.
  ...HANDOFF_ACKS,
];

export type PhraseCacheOptions = {
  /** Longest line (after whitespace normalisation) that is cached. Default 60. */
  maxChars?: number;
  /** In-memory LRU bounds. Defaults 256 entries, 16 MB of PCM. */
  maxEntries?: number;
  maxBytes?: number;
  /** Directory for the on-disk layer; null disables it. */
  dir?: string | null;
  /** Extra key part for a voice the provider does not expose as `voice` (default: provider label, model, voice). */
  voiceKey?: string;
  /** Lines synthesised on `prewarm()` when not already on disk (only when `dir` is set). Default STARTUP_PHRASES. */
  phrases?: readonly string[];
  /** How long a streamed text may wait for its end before it is treated as an LLM reply and passed through. Default 40 ms. */
  holdMs?: number;
};

export type TtsChars = { chars: number; cachedChars: number };

/** Characters sent to the provider vs served from cache. One instance per TTS (i.e. per session). */
export class TtsUsage {
  #turn: TtsChars = { chars: 0, cachedChars: 0 };
  readonly total = { chars: 0, cachedChars: 0, prewarmChars: 0, audioMs: 0 };
  /**
   * Called once per synthesis with the time from its text being handed over (to the provider, or to the cache) to its
   * first audio frame. The voice meter records it as "tts.first_audio" / "tts.first_audio.cached".
   */
  onFirstAudio: ((ms: number, source: "provider" | "cache") => void) | null = null;

  /** Reports one synthesis' first audio (never throws). */
  firstAudio(startedAt: number, source: "provider" | "cache"): void {
    try {
      this.onFirstAudio?.(Math.max(0, Date.now() - startedAt), source);
    } catch {}
  }

  provider(n: number): void {
    this.#turn.chars += n;
    this.total.chars += n;
  }

  cached(n: number): void {
    this.#turn.cachedChars += n;
    this.total.cachedChars += n;
  }

  prewarm(n: number): void {
    this.total.prewarmChars += n;
  }

  /** One frame of audio handed to the session. */
  audio(frame: AudioFrame): void {
    if (frame.sampleRate > 0) this.total.audioMs += (frame.samplesPerChannel / frame.sampleRate) * 1000;
  }

  /** Counts since the last call; the turn log calls this when it writes a turn. */
  take(): TtsChars {
    const t = this.#turn;
    this.#turn = { chars: 0, cachedChars: 0 };
    return t;
  }
}

/** Whitespace does not change what is heard; case and punctuation do (prosody), so they stay in the key. */
export const normalisePhrase = (s: string) => s.replace(/\s+/g, " ").trim();

/** In-memory LRU of PCM by phrase, bounded by entry count and bytes (Map iteration order is insertion order). */
export class PcmLru {
  #map = new Map<string, Int16Array>();
  #bytes = 0;

  constructor(
    private readonly maxEntries: number,
    private readonly maxBytes: number,
  ) {}

  get size(): number {
    return this.#map.size;
  }

  get bytes(): number {
    return this.#bytes;
  }

  get(key: string): Int16Array | undefined {
    const v = this.#map.get(key);
    if (v) {
      this.#map.delete(key);
      this.#map.set(key, v);
    }
    return v;
  }

  set(key: string, pcm: Int16Array): void {
    if (pcm.byteLength > this.maxBytes) return;
    const old = this.#map.get(key);
    if (old) {
      this.#bytes -= old.byteLength;
      this.#map.delete(key);
    }
    this.#map.set(key, pcm);
    this.#bytes += pcm.byteLength;
    for (const [k, v] of this.#map) {
      if (this.#map.size <= this.maxEntries && this.#bytes <= this.maxBytes) break;
      this.#map.delete(k);
      this.#bytes -= v.byteLength;
    }
  }
}

type Emit = (frame: AudioFrame, final: boolean) => void;

/** Holds back one frame so the very last can be marked final (the SDK's metrics close a segment on `final`). */
function frameSink(put: Emit): { push: (f: AudioFrame) => void; end: () => void } {
  let last: AudioFrame | null = null;
  return {
    push(f) {
      if (last) put(last, false);
      last = f;
    },
    end() {
      if (last) put(last, true);
      last = null;
    },
  };
}

function concatPcm(chunks: Int16Array[]): Int16Array {
  const out = new Int16Array(chunks.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

export class PhraseCacheTTS extends tts.TTS {
  label: string;
  readonly usage = new TtsUsage();
  readonly memory: PcmLru;
  readonly inner: tts.TTS;
  readonly opts: Required<Omit<PhraseCacheOptions, "dir" | "voiceKey">> & { dir: string | null; voiceKey: string };
  /** Lines being synthesised (or read from disk) right now, so two asks for the same line pay once. */
  #pending = new Map<string, Promise<Int16Array | null>>();
  #onDisk = new Set<string>();
  #warmed = false;
  #closed = new AbortController();

  constructor(inner: tts.TTS, opts: PhraseCacheOptions = {}) {
    super(inner.sampleRate, inner.numChannels, inner.capabilities);
    this.inner = inner;
    this.label = `${inner.label}+phrase-cache`;
    const voice = (inner as unknown as { voice?: unknown }).voice;
    this.opts = {
      maxChars: 60,
      maxEntries: 256,
      maxBytes: 16 * 1024 * 1024,
      phrases: STARTUP_PHRASES,
      holdMs: 40,
      ...opts,
      dir: opts.dir ?? null,
      voiceKey: opts.voiceKey ?? [inner.label, inner.model, typeof voice === "string" ? voice : "", inner.sampleRate, inner.numChannels].join("|"),
    };
    this.memory = new PcmLru(this.opts.maxEntries, this.opts.maxBytes);
    // The session listens on this instance; a provider error must reach it as before (and an `error` event with no
    // listener would throw inside the provider's stream).
    inner.on("error", (e) => this.emit("error", e));
  }

  get model(): string {
    return this.inner.model;
  }

  get provider(): string {
    return this.inner.provider;
  }

  get _wrappedTts(): readonly tts.TTS[] {
    return [this.inner];
  }

  /** True when `text` is in memory now (a hit; a disk hit is still timed as the provider's, the safe side). */
  isCached(text: string): boolean {
    return !!this.memory.get(normalisePhrase(text));
  }

  /** True when `text` is short enough to be served from / stored in the cache. */
  cacheable(text: string): boolean {
    const n = normalisePhrase(text);
    return n.length > 0 && n.length <= this.opts.maxChars;
  }

  synthesize(text: string, connOptions?: APIConnectOptions, abortSignal?: AbortSignal): tts.ChunkedStream {
    return new CachedChunkedStream(this, text, connOptions, abortSignal);
  }

  stream(options?: { connOptions?: APIConnectOptions }): tts.SynthesizeStream {
    return new CachedSynthesizeStream(this, options?.connOptions);
  }

  prewarm(): void {
    this.inner.prewarm();
    if (this.#warmed || !this.opts.dir) return;
    this.#warmed = true;
    void this.#warmPhrases();
  }

  async releaseIdleConnections(): Promise<void> {
    await this.inner.releaseIdleConnections();
  }

  async close(): Promise<void> {
    this.#closed.abort();
    await this.inner.close();
    await super.close();
  }

  /** Startup lines missing from disk are synthesised once, one at a time; with the disk layer this is a one-off cost. */
  async #warmPhrases(): Promise<void> {
    for (const raw of this.opts.phrases) {
      if (this.#closed.signal.aborted) return;
      const key = normalisePhrase(raw);
      if (!this.cacheable(key) || this.memory.get(key)) continue;
      try {
        await this.speakCached(key, this.#closed.signal, () => {}, "prewarm");
      } catch (e) {
        console.warn(`[tts-cache] prewarm of "${key}" failed: ${(e as Error).message}`);
        return;
      }
    }
  }

  #file(key: string): string {
    const hash = createHash("sha1").update(`${this.opts.voiceKey}\n${key}`).digest("hex");
    return join(this.opts.dir!, `${hash}.pcm`);
  }

  async #readDisk(key: string): Promise<Int16Array | null> {
    if (!this.opts.dir) return null;
    try {
      const buf = await readFile(this.#file(key));
      if (buf.byteLength < 2) return null;
      this.#onDisk.add(key);
      // Copy into an aligned buffer: a Buffer's byteOffset need not be a multiple of 2.
      return new Int16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength - (buf.byteLength % 2)));
    } catch {
      return null;
    }
  }

  /** Best effort: write to a temp file and rename, so a concurrent job never reads half a phrase. */
  #writeDisk(key: string, pcm: Int16Array): void {
    const dir = this.opts.dir;
    if (!dir || this.#onDisk.has(key)) return;
    this.#onDisk.add(key);
    const file = this.#file(key);
    const tmp = `${file}.${process.pid}.${shortuuid()}.tmp`;
    mkdir(dir, { recursive: true })
      .then(() => writeFile(tmp, Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength)))
      .then(() => rename(tmp, file))
      .catch((e: Error) => {
        this.#onDisk.delete(key);
        console.warn(`[tts-cache] could not write "${key}": ${e.message}`);
      });
  }

  /** Splits cached PCM into 20 ms frames, like the providers emit. */
  replay(pcm: Int16Array, emit: Emit): void {
    const bstream = new AudioByteStream(this.sampleRate, this.numChannels, this.sampleRate / 50);
    const sink = frameSink(emit);
    const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    for (const f of bstream.write(bytes)) sink.push(f);
    for (const f of bstream.flush()) sink.push(f);
    sink.end();
  }

  /**
   * Speaks one short line: from memory, from a synthesis of the same line already running, from disk, or (miss) from
   * the provider's one-shot `synthesize()`, emitting frames as they arrive and storing the result when it completed.
   * Returns false when the provider failed or the request was aborted (the provider's error was already forwarded).
   */
  async speakCached(text: string, signal: AbortSignal, emit: Emit, purpose: "turn" | "prewarm" = "turn"): Promise<boolean> {
    const key = normalisePhrase(text);
    for (let attempt = 0; attempt < 3; attempt++) {
      let pcm = this.memory.get(key) ?? null;
      if (pcm) {
        // Asked for again: a proven repeat, worth keeping across sessions.
        this.#writeDisk(key, pcm);
      } else {
        const pending = this.#pending.get(key);
        if (pending) pcm = await pending;
      }
      if (signal.aborted) return false;
      if (pcm) {
        if (purpose === "turn") this.usage.cached(key.length);
        this.replay(pcm, emit);
        return true;
      }
      if (this.#pending.has(key)) continue; // another request started between our checks; wait on it instead
      const job = this.#fetch(key, signal, emit, purpose);
      this.#pending.set(key, job.then((r) => r.pcm));
      try {
        const r = await job;
        return r.ok;
      } finally {
        this.#pending.delete(key);
      }
    }
    return false;
  }

  async #fetch(key: string, signal: AbortSignal, emit: Emit, purpose: "turn" | "prewarm"): Promise<{ ok: boolean; pcm: Int16Array | null }> {
    const disk = await this.#readDisk(key);
    if (disk) {
      this.memory.set(key, disk);
      if (signal.aborted) return { ok: false, pcm: disk };
      if (purpose === "turn") this.usage.cached(key.length);
      this.replay(disk, emit);
      return { ok: true, pcm: disk };
    }
    if (purpose === "turn") this.usage.provider(key.length);
    else this.usage.prewarm(key.length);
    const stream = this.inner.synthesize(key, undefined, signal);
    const chunks: Int16Array[] = [];
    const sink = frameSink(emit);
    try {
      for await (const ev of stream) {
        chunks.push(ev.frame.data.slice());
        sink.push(ev.frame);
      }
    } finally {
      stream.close();
    }
    sink.end();
    if (signal.aborted || stream.error || chunks.length === 0) return { ok: false, pcm: null };
    const pcm = concatPcm(chunks);
    this.memory.set(key, pcm);
    if (purpose === "prewarm") this.#writeDisk(key, pcm);
    return { ok: true, pcm };
  }
}

/** `synthesize()`: a short line goes through the cache, anything longer straight to the provider. */
class CachedChunkedStream extends tts.ChunkedStream {
  label: string;

  constructor(
    private readonly owner: PhraseCacheTTS,
    text: string,
    private readonly conn?: APIConnectOptions,
    abortSignal?: AbortSignal,
  ) {
    super(text, owner, conn, abortSignal);
    this.label = `${owner.label}.ChunkedStream`;
  }

  protected async run(): Promise<void> {
    const requestId = shortuuid();
    const started = Date.now();
    let source: "provider" | "cache" = "provider";
    let first = true;
    const emit: Emit = (frame, final) => {
      if (this.queue.closed) return;
      if (first) {
        first = false;
        this.owner.usage.firstAudio(started, source);
      }
      this.owner.usage.audio(frame);
      this.queue.put({ requestId, segmentId: requestId, frame, final });
    };
    if (this.owner.cacheable(this.inputText)) {
      source = this.owner.isCached(this.inputText) ? "cache" : "provider";
      await this.owner.speakCached(this.inputText, this.abortSignal, emit);
      return;
    }
    this.owner.usage.provider(this.inputText.length);
    const inner = this.owner.inner.synthesize(this.inputText, this.conn, this.abortSignal);
    try {
      for await (const ev of inner) emit(ev.frame, ev.final);
    } finally {
      inner.close();
    }
  }
}

/** `stream()`: see the file comment for how a said line is told apart from an LLM reply. */
class CachedSynthesizeStream extends tts.SynthesizeStream {
  label: string;

  constructor(
    private readonly owner: PhraseCacheTTS,
    private readonly conn?: APIConnectOptions,
  ) {
    super(owner, conn);
    this.label = `${owner.label}.SynthesizeStream`;
  }

  protected async run(): Promise<void> {
    const owner = this.owner;
    const requestId = shortuuid();
    /** When this stream's first text was handed over, and to whom; the first frame after it reports the latency. */
    let handedAt: number | null = null;
    let source: "provider" | "cache" = "provider";
    let reported = false;
    const handed = (to: "provider" | "cache") => {
      if (handedAt !== null) return;
      handedAt = Date.now();
      source = to;
    };
    const put = (frame: AudioFrame, final: boolean) => {
      if (this.queue.closed) return;
      if (handedAt !== null && !reported) {
        reported = true;
        owner.usage.firstAudio(handedAt, source);
      }
      owner.usage.audio(frame);
      this.queue.put({ requestId, segmentId: requestId, frame, final });
    };

    let inner: tts.SynthesizeStream | null = null;
    let forwarding: Promise<void> | null = null;
    const passText = (text: string) => {
      if (!text) return;
      if (!inner) {
        const s = owner.inner.stream({ connOptions: this.conn });
        inner = s;
        this.abortSignal.addEventListener("abort", () => s.close(), { once: true });
        forwarding = (async () => {
          for await (const ev of s) {
            if (ev === tts.SynthesizeStream.END_OF_STREAM) break;
            put(ev.frame, ev.final);
          }
        })();
      }
      this.markStarted();
      handed("provider");
      owner.usage.provider(text.length);
      inner.pushText(text);
    };

    let buf = "";
    /** First text of the current segment arrived at; null while nothing is held. */
    let heldSince: number | null = null;
    let pendingNext: Promise<IteratorResult<string | typeof CachedSynthesizeStream.FLUSH_SENTINEL>> | null = null;
    const TIMEOUT = Symbol("timeout");

    const endSegment = async () => {
      const text = buf;
      buf = "";
      heldSince = null;
      if (!text.trim()) return;
      if (owner.cacheable(text)) {
        this.markStarted();
        handed(owner.isCached(text) ? "cache" : "provider");
        await owner.speakCached(text, this.abortSignal, put);
      } else {
        passText(text);
        (inner as tts.SynthesizeStream | null)?.flush();
      }
    };

    while (!this.abortSignal.aborted) {
      pendingNext ??= this.input.next();
      let item: IteratorResult<string | typeof CachedSynthesizeStream.FLUSH_SENTINEL> | typeof TIMEOUT;
      if (heldSince !== null) {
        const left = Math.max(0, owner.opts.holdMs - (Date.now() - heldSince));
        let timer: NodeJS.Timeout | undefined;
        item = await Promise.race([pendingNext, new Promise<typeof TIMEOUT>((r) => (timer = setTimeout(() => r(TIMEOUT), left)))]);
        clearTimeout(timer);
      } else {
        item = await pendingNext;
      }
      if (item === TIMEOUT) {
        // Still streaming in: an LLM reply. Hand it to the provider from here on.
        passText(buf);
        buf = "";
        heldSince = null;
        continue;
      }
      pendingNext = null;
      if (item.done) break;
      const value = item.value;
      if (value === CachedSynthesizeStream.FLUSH_SENTINEL) {
        if (inner) (inner as tts.SynthesizeStream).flush();
        else await endSegment();
        continue;
      }
      if (inner) {
        passText(value);
        continue;
      }
      buf += value;
      heldSince ??= Date.now();
      if (!owner.cacheable(buf) && buf.trim()) {
        passText(buf);
        buf = "";
        heldSince = null;
      }
    }

    if (!inner && buf) await endSegment();
    const s = inner as tts.SynthesizeStream | null;
    if (s) {
      s.endInput();
      await forwarding;
      // A provider failure was already reported through the forwarded `error` event. Throwing here would report it
      // twice and let the base class retry a stream whose input has been consumed, so the stream just ends.
      if (s.error && !this.abortSignal.aborted) console.warn(`[tts-cache] ${owner.inner.label} stream failed: ${s.error.message}`);
    }
    if (!this.queue.closed) this.queue.put(tts.SynthesizeStream.END_OF_STREAM);
  }
}

/** Wraps a provider; the cache directory comes from AGENT_TTS_CACHE_DIR (default .agent-logs/tts-cache, "off" disables). */
export function withPhraseCache(inner: tts.TTS, opts: PhraseCacheOptions = {}): PhraseCacheTTS {
  const env = process.env.AGENT_TTS_CACHE_DIR?.trim();
  const dir = opts.dir !== undefined ? opts.dir : env === "off" ? null : env || ".agent-logs/tts-cache";
  return new PhraseCacheTTS(inner, { ...opts, dir });
}

/** The counters of a session's TTS, when it is wrapped (null for the browser voice or an unwrapped provider). */
export function ttsUsageOf(t: tts.TTS | undefined | null): TtsUsage | null {
  return t instanceof PhraseCacheTTS ? t.usage : null;
}
