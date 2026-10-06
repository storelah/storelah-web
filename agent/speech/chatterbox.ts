/**
 * Self-hosted Chatterbox Multilingual (Resemble AI, open source) as a LiveKit `tts.TTS`, over the local server in
 * infra/chatterbox/server.py (`pnpm chatterbox:serve`; see infra/chatterbox/README.md).
 *
 * Server protocol:
 *   POST {url}/tts  { text, language, voice? }  -> chunked raw PCM16 LE mono, header X-Sample-Rate (24000)
 *   GET  {url}/health                            -> { status, device, sample_rate, model, languages, voices }
 * The server splits a request's text into sentences and writes each one as soon as it is generated; the model has no
 * token-level streaming, so a sentence is the smallest unit of latency.
 *
 * Language (per request): Chatterbox needs a language id, and Malay ("ms") is one of its 23. Each request (each
 * sentence when streaming) is spoken as Malay when `looksMalay()` finds enough common Malay words in it, otherwise in
 * CHATTERBOX_LANGUAGE (default "en"). Set `detectMalay: false` to always use the configured language.
 *
 * Voice: CHATTERBOX_VOICE names infra/chatterbox/voices/<name>.wav (a reference clip); unset means the model's built-in
 * voice. The public `voice` is "<name or default>@<language>" ("@en+ms" while Malay detection is on), so the phrase
 * cache key changes whenever voice or language setup changes.
 *
 * Latency (Apple M4, 16 GB, MPS, 2026-10-06): first audio ~2.5-4.5 s for a short sentence, ~5-9 s for a longer one,
 * real-time factor ~1.5-2.5 — slower than real time, so it is a local quality/cost experiment, not a live voice yet.
 * Because generation is that slow, requests get at least `timeoutMs` (default 60 s) even when LiveKit's connection
 * options ask for less.
 *
 * `stream()` splits LLM text into sentences locally, requests each sentence as soon as it is complete (two in flight,
 * so the server never idles between sentences; it runs one at a time) and plays them strictly in order. Failures: HTTP
 * errors become `APIStatusError`, network errors `APIConnectionError`, slow responses `APITimeoutError`; once audio has
 * been emitted errors are made non-retryable so a retry never repeats speech. An abort cancels in-flight requests.
 */
import http from "node:http";
import https from "node:https";
import { APIConnectionError, APIError, APIStatusError, APITimeoutError, AudioByteStream, shortuuid, tokenize, tts, type APIConnectOptions } from "@livekit/agents";
import type { AudioFrame } from "@livekit/rtc-node";
import { agentConfig } from "../config";

export type ChatterboxTTSOptions = {
  /** Server base URL (CHATTERBOX_URL), e.g. http://127.0.0.1:8004. */
  url: string;
  /** Language for text that does not look Malay (CHATTERBOX_LANGUAGE), e.g. "en". */
  language: string;
  /** Reference clip name in infra/chatterbox/voices (CHATTERBOX_VOICE); null = built-in voice. */
  voice: string | null;
  /** Speak text that looks Malay as "ms". Default true. */
  detectMalay?: boolean;
  /** The server's output rate; checked against X-Sample-Rate. Default 24000. */
  sampleRate?: number;
  /** Minimum wait for the first audio / between chunks. Default 60 s (a sentence can take 10-25 s on a laptop). */
  timeoutMs?: number;
  /** Sentences of one streamed reply requested at once (played in order). Default 2. */
  maxParallel?: number;
};

const NUM_CHANNELS = 1;
const MAX_ERROR_BODY = 4096;
const MODEL = "chatterbox-multilingual-v3";

/** Common Malay function words and everyday verbs that are not also English words. */
const MALAY_WORDS = new Set(
  (
    "yang dan untuk dengan ini itu sudah dah belum saya aku awak anda kamu kita kami dia mereka berapa apa siapa bila " +
    "mana kenapa bagaimana macam mana tidak tak bukan ada boleh akan nak mahu hendak dari daripada kepada pada dalam " +
    "ke di atau juga lagi sahaja saja je harga harganya simpan disimpan beli bayar makan minum tengah hari pagi petang " +
    "malam semalam esok hari minggu bulan tahun satu dua tiga empat lima enam tujuh lapan sembilan sepuluh belas puluh " +
    "ratus ribu sen terima kasih tolong baik betul salah ya okey lah kah pun sangat banyak sikit sedikit perbelanjaan " +
    "belanja duit wang jumlah semua"
  ).split(" "),
);

/**
 * True when at least 30% of the words are common Malay words, and at least two of them (one is enough for a reply
 * of up to three words, e.g. "Berapa?"). "Is it for makan?" stays English; "Okay, saya dah simpan RM12 for lunch"
 * is Malay.
 */
export function looksMalay(text: string): boolean {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  if (!words.length) return false;
  const hits = words.filter((w) => MALAY_WORDS.has(w)).length;
  return hits / words.length >= 0.3 && (hits >= 2 || (hits >= 1 && words.length <= 3));
}

export class ChatterboxTTS extends tts.TTS {
  label = "chatterbox.MultilingualTTS";
  private opts: Required<Omit<ChatterboxTTSOptions, "voice">> & { voice: string | null };
  private agent: http.Agent;

  constructor(opts: ChatterboxTTSOptions) {
    const sampleRate = opts.sampleRate ?? 24_000;
    super(sampleRate, NUM_CHANNELS, { streaming: true });
    this.opts = { detectMalay: true, timeoutMs: 60_000, maxParallel: 2, ...opts, url: opts.url.replace(/\/$/, ""), sampleRate };
    const agentOpts: http.AgentOptions = { keepAlive: true, keepAliveMsecs: 30_000, maxSockets: 4, maxFreeSockets: 4 };
    this.agent = this.isHttps ? new https.Agent(agentOpts) : new http.Agent(agentOpts);
  }

  get model(): string {
    return MODEL;
  }

  get provider(): string {
    return "chatterbox";
  }

  /** Voice plus language setup, so a cache keyed on it never replays audio made with other settings. */
  get voice(): string {
    return `${this.opts.voice ?? "default"}@${this.opts.language}${this.opts.detectMalay && this.opts.language !== "ms" ? "+ms" : ""}`;
  }

  get maxParallel(): number {
    return Math.max(1, this.opts.maxParallel);
  }

  /** The language id a request with this text is sent with. */
  languageFor(text: string): string {
    return this.opts.detectMalay && looksMalay(text) ? "ms" : this.opts.language;
  }

  private get isHttps(): boolean {
    return this.opts.url.startsWith("https:");
  }

  private transport(): typeof http | typeof https {
    return this.isHttps ? https : http;
  }

  updateOptions(opts: Partial<Pick<ChatterboxTTSOptions, "voice" | "language" | "detectMalay">>) {
    this.opts = { ...this.opts, ...opts };
  }

  synthesize(text: string, connOptions?: APIConnectOptions, abortSignal?: AbortSignal): tts.ChunkedStream {
    return new ChatterboxChunkedStream(this, text, connOptions, abortSignal);
  }

  stream(options?: { connOptions?: APIConnectOptions }): tts.SynthesizeStream {
    return new ChatterboxSynthesizeStream(this, options?.connOptions);
  }

  /** Opens the keep-alive connection with GET /health ahead of the first reply. Never throws. */
  prewarm(): void {
    const req = this.transport().request(`${this.opts.url}/health`, { method: "GET", agent: this.agent, timeout: 5_000 }, (res) => res.resume());
    req.on("timeout", () => req.destroy());
    req.on("error", () => {});
    req.end();
  }

  async close(): Promise<void> {
    this.agent.destroy();
    await super.close();
  }

  /** @internal The timeout a request actually gets: LiveKit's, but never below `timeoutMs`. */
  _timeout(connTimeoutMs: number | undefined): number {
    return Math.max(connTimeoutMs ?? 0, this.opts.timeoutMs);
  }

  /**
   * @internal One /tts request. Calls `onAudio` with raw PCM16 as it arrives and resolves when the body ends.
   * `timeoutMs` bounds the wait for the response headers and any later gap between chunks.
   */
  _request(text: string, timeoutMs: number, signal: AbortSignal, onAudio: (pcm: Buffer) => void): Promise<void> {
    const { url, voice, sampleRate } = this.opts;
    const language = this.languageFor(text);
    const body = JSON.stringify({ text, language, ...(voice ? { voice } : {}) });
    return new Promise<void>((resolve, reject) => {
      if (signal.aborted) return resolve();
      let settled = false;
      const finish = (err?: unknown) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", onAbort);
        if (err) reject(err);
        else resolve();
      };
      const onAbort = () => {
        req.destroy();
        finish();
      };
      const req = this.transport().request(
        `${url}/tts`,
        {
          method: "POST",
          agent: this.agent,
          timeout: timeoutMs,
          headers: { "Content-Type": "application/json", Accept: "audio/pcm", "Content-Length": Buffer.byteLength(body) },
        },
        (res) => {
          const status = res.statusCode ?? 0;
          if (status < 200 || status >= 300) {
            const chunks: Buffer[] = [];
            let size = 0;
            res.on("data", (c: Buffer) => {
              if (size < MAX_ERROR_BODY) chunks.push(c);
              size += c.length;
            });
            res.on("end", () => {
              const raw = Buffer.concat(chunks).toString("utf8").slice(0, MAX_ERROR_BODY);
              finish(new APIStatusError({ message: `Chatterbox HTTP ${status}: ${raw || res.statusMessage}`, options: { statusCode: status, body: parseBody(raw) } }));
            });
            res.on("error", (e) => finish(new APIConnectionError({ message: `Chatterbox: ${e.message}` })));
            return;
          }
          const rate = Number(res.headers["x-sample-rate"]);
          if (rate && rate !== sampleRate) {
            req.destroy();
            finish(new APIError(`Chatterbox server sends ${rate} Hz audio, adapter expects ${sampleRate} Hz (set sampleRate)`, { retryable: false }));
            return;
          }
          // Keep sample alignment: a chunk boundary may split a 16-bit sample.
          let odd: Buffer | null = null;
          res.on("data", (c: Buffer) => {
            if (settled) return;
            const buf: Buffer = odd ? Buffer.concat([odd, c]) : c;
            const even = buf.length - (buf.length % 2);
            odd = even < buf.length ? buf.subarray(even) : null;
            if (even) onAudio(buf.subarray(0, even));
          });
          res.on("end", () => finish());
          res.on("aborted", () => finish(new APIConnectionError({ message: "Chatterbox closed mid-response (generation failed? see the server log)" })));
          res.on("error", (e) => finish(new APIConnectionError({ message: `Chatterbox: ${e.message}` })));
        },
      );
      req.on("timeout", () => {
        req.destroy();
        finish(new APITimeoutError({ message: `Chatterbox timed out after ${timeoutMs} ms` }));
      });
      req.on("error", (e) => finish(signal.aborted ? undefined : new APIConnectionError({ message: `Chatterbox at ${url}: ${e.message}` })));
      signal.addEventListener("abort", onAbort, { once: true });
      req.end(body);
    });
  }
}

/** The adapter configured from CHATTERBOX_URL / CHATTERBOX_LANGUAGE / CHATTERBOX_VOICE (agentConfig().chatterbox()). */
export function chatterboxTTS(opts: Partial<ChatterboxTTSOptions> = {}): ChatterboxTTS {
  return new ChatterboxTTS({ ...agentConfig().chatterbox(), ...opts });
}

function parseBody(raw: string): object | null {
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === "object" ? v : { text: raw };
  } catch {
    return raw ? { text: raw } : null;
  }
}

/** Once audio has been handed downstream a retry would speak it twice, so later failures are reported as final. */
function noRetryAfterAudio(e: unknown, emittedAudio: boolean): unknown {
  if (emittedAudio && e instanceof APIError && e.retryable) return new APIError(e.message, { retryable: false });
  return e;
}

/** Turns PCM chunks into 20 ms frames, holding back the latest so the very last one can be marked `final`. */
class FrameEmitter {
  private bstream: AudioByteStream;
  private last: AudioFrame | undefined;
  emitted = false;

  constructor(
    sampleRate: number,
    private put: (frame: AudioFrame, final: boolean) => void,
  ) {
    this.bstream = new AudioByteStream(sampleRate, NUM_CHANNELS, sampleRate / 50);
  }

  write(pcm: Buffer) {
    const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    for (const frame of this.bstream.write(bytes)) this.push(frame);
  }

  private push(frame: AudioFrame) {
    if (this.last) this.put(this.last, false);
    this.last = frame;
    this.emitted = true;
  }

  finish() {
    for (const frame of this.bstream.flush()) this.push(frame);
    if (this.last) this.put(this.last, true);
    this.last = undefined;
  }
}

/** One-shot synthesis (`session.say`): one request; the server splits it into sentences and streams each one. */
class ChatterboxChunkedStream extends tts.ChunkedStream {
  label = "chatterbox.MultilingualTTS.ChunkedStream";
  private owner: ChatterboxTTS;
  private timeoutMs: number;

  constructor(owner: ChatterboxTTS, text: string, connOptions?: APIConnectOptions, abortSignal?: AbortSignal) {
    super(text, owner, connOptions, abortSignal);
    this.owner = owner;
    this.timeoutMs = owner._timeout(connOptions?.timeoutMs);
  }

  protected async run(): Promise<void> {
    const requestId = shortuuid();
    const out = new FrameEmitter(this.owner.sampleRate, (frame, final) => {
      if (!this.queue.closed) this.queue.put({ requestId, segmentId: requestId, frame, final });
    });
    const signal = this.abortSignal;
    const text = this.inputText.trim();
    if (!text) return;
    try {
      await this.owner._request(text, this.timeoutMs, signal, (pcm) => out.write(pcm));
      if (signal.aborted) return;
      out.finish();
    } catch (e) {
      if (signal.aborted) return;
      throw noRetryAfterAudio(e, out.emitted);
    }
  }
}

/** A sentence's request: buffers PCM until it is this sentence's turn to play, then forwards it live. */
class SentenceJob {
  private chunks: Buffer[] = [];
  private sink: ((pcm: Buffer) => void) | null = null;
  readonly done: Promise<void>;

  constructor(owner: ChatterboxTTS, text: string, timeoutMs: number, signal: AbortSignal) {
    this.done = owner._request(text, timeoutMs, signal, (pcm) => (this.sink ? this.sink(pcm) : this.chunks.push(pcm)));
    // Errors surface when the job is played; an unplayed job's rejection must not go unhandled.
    this.done.catch(() => {});
  }

  async play(sink: (pcm: Buffer) => void): Promise<void> {
    for (const c of this.chunks) sink(c);
    this.chunks = [];
    this.sink = sink;
    await this.done;
  }
}

/**
 * Streaming synthesis for LLM output: sentences are split locally, each is requested (with its own language) as soon
 * as it is complete, up to `maxParallel` at once, and played strictly in order. One stream is one segment.
 */
class ChatterboxSynthesizeStream extends tts.SynthesizeStream {
  label = "chatterbox.MultilingualTTS.SynthesizeStream";
  private owner: ChatterboxTTS;

  constructor(owner: ChatterboxTTS, connOptions?: APIConnectOptions) {
    super(owner, connOptions);
    this.owner = owner;
  }

  protected async run(): Promise<void> {
    const requestId = shortuuid();
    const tokenizer = new tokenize.basic.SentenceTokenizer().stream();
    const out = new FrameEmitter(this.owner.sampleRate, (frame, final) => {
      if (!this.queue.closed) this.queue.put({ requestId, segmentId: requestId, frame, final });
    });
    const signal = this.abortSignal;
    const timeoutMs = this.owner._timeout(this.connOptions.timeoutMs);
    // A failed sentence cancels the ones requested after it.
    const local = new AbortController();
    let wake: (() => void) | null = null;
    const notify = () => {
      wake?.();
      wake = null;
    };
    const onAbort = () => {
      local.abort();
      notify();
    };
    signal.addEventListener("abort", onAbort, { once: true });

    const pumpInput = (async () => {
      for await (const item of this.input) {
        if (item === ChatterboxSynthesizeStream.FLUSH_SENTINEL) tokenizer.flush();
        else tokenizer.pushText(item);
      }
      tokenizer.endInput();
    })();

    const pending: SentenceJob[] = [];
    let inputDone = false;
    let slots = this.owner.maxParallel;
    let freeSlot: (() => void) | null = null;
    const producer = (async () => {
      try {
        for await (const ev of tokenizer) {
          const text = ev.token.trim();
          if (!text) continue;
          while (slots <= 0 && !local.signal.aborted) await new Promise<void>((r) => (freeSlot = r));
          if (local.signal.aborted) break;
          slots--;
          this.markStarted();
          pending.push(new SentenceJob(this.owner, text, timeoutMs, local.signal));
          notify();
        }
      } finally {
        inputDone = true;
        notify();
      }
    })();

    try {
      for (;;) {
        if (!pending.length) {
          if (inputDone) break;
          await new Promise<void>((r) => (wake = r));
          if (signal.aborted) return;
          continue;
        }
        const job = pending.shift()!;
        try {
          await job.play((pcm) => out.write(pcm));
        } finally {
          slots++;
          const f = freeSlot as (() => void) | null;
          freeSlot = null;
          f?.();
        }
        if (signal.aborted) return;
      }
      await producer;
      if (signal.aborted) return;
      out.finish();
      if (!this.queue.closed) this.queue.put(ChatterboxSynthesizeStream.END_OF_STREAM);
    } catch (e) {
      if (signal.aborted) return;
      throw noRetryAfterAudio(e, out.emitted);
    } finally {
      local.abort();
      signal.removeEventListener("abort", onAbort);
      const f = freeSlot as (() => void) | null;
      f?.();
      producer.catch(() => {});
      tokenizer.close();
      // Not awaited: after a failure the input may stay open until the LLM finishes; it ends when the stream closes.
      pumpInput.catch(() => {});
    }
  }
}
