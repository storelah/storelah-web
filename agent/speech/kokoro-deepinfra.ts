/**
 * Kokoro-82M on DeepInfra as a LiveKit `tts.TTS`, over DeepInfra's OpenAI-compatible speech endpoint.
 *
 * API (verified 2026-10-06 from the model's published schema, https://api.deepinfra.com/models/hexgrad/Kokoro-82M/schema/openai-tts,
 * and docs, https://deepinfra.com/hexgrad/Kokoro-82M/api and …/docs/openai-tts-http.md):
 *   POST {baseUrl}/audio/speech   (baseUrl = https://api.deepinfra.com/v1/openai)
 *   Authorization: Bearer $DEEPINFRA_API_KEY
 *   { model: "hexgrad/Kokoro-82M", input, voice: "af_heart", response_format: "pcm", speed: 0.25–4 (default 1) }
 * `response_format` is one of mp3, opus, flac, wav, pcm; the docs recommend pcm "for lowest latency (fastest initial
 * audio chunk)". The body is the raw audio, so it is read incrementally as it arrives. PCM is 16-bit little-endian mono
 * at Kokoro's native 24 kHz (OpenAI's pcm convention; no sample rate field in the OpenAI variant). If a WAV header ever
 * comes back instead, it is detected and skipped, and its sample rate is checked.
 * The native endpoint (POST https://api.deepinfra.com/v1/inference/hexgrad/Kokoro-82M, `{ text, preset_voice: [..],
 * output_format, speed, stream, sample_rate }`) answers JSON with the audio base64-encoded inside it unless `stream`
 * is set; the OpenAI route returns bytes directly, which is simpler to read progressively, so it is the one used here.
 * Price: $0.62 per 1M input characters. An unauthenticated request answers 401 `{"detail":"missing API key"}`.
 *
 * Voices are English (af_* / am_* American, bf_* / bm_* British) plus a handful for es, fr, hi, it, ja, pt and zh.
 * There is NO Malay voice or Malay phonemiser: Malay text is read with English pronunciation, so "dua belas ringgit"
 * comes out anglicised. Use Qwen (or the browser voice) when replies are in Malay.
 *
 * Latency: requests go through a keep-alive agent, so after the first request the TLS connection is reused and a
 * sentence only pays for synthesis. `prewarm()` opens that connection ahead of the first reply. `stream()` splits LLM
 * text into sentences locally and requests each sentence as soon as it is complete (a couple in flight at once), but
 * plays them strictly in order.
 *
 * Failures: HTTP errors become `APIStatusError` (4xx other than 408/429 are not retried), network errors
 * `APIConnectionError`, slow responses `APITimeoutError`. Once any audio has been emitted, errors are made non-retryable
 * so a retry never repeats speech. An abort cancels the in-flight requests and ends quietly.
 */
import http from "node:http";
import https from "node:https";
import { APIConnectionError, APIError, APIStatusError, APITimeoutError, AudioByteStream, shortuuid, tokenize, tts, type APIConnectOptions } from "@livekit/agents";
import type { AudioFrame } from "@livekit/rtc-node";
import { agentConfig } from "../config";

export type KokoroTTSOptions = {
  apiKey: string;
  /** OpenAI-compatible base URL, e.g. https://api.deepinfra.com/v1/openai (DEEPINFRA_BASE_URL). */
  baseUrl: string;
  /** e.g. hexgrad/Kokoro-82M (KOKORO_MODEL). */
  model: string;
  /** e.g. af_heart (KOKORO_VOICE). English voices only make sense here: Kokoro has no Malay. */
  voice: string;
  /** 0.25–4, default 1. */
  speed?: number;
  /** Kokoro's native rate is 24 kHz; only change it if the endpoint is a different server. */
  sampleRate?: number;
  /** How many sentences of one streamed reply may be requested at once (played in order). Default 2. */
  maxParallel?: number;
};

const NUM_CHANNELS = 1;
const MAX_ERROR_BODY = 4096;

export class KokoroDeepInfraTTS extends tts.TTS {
  label = "deepinfra.KokoroTTS";
  private opts: Required<KokoroTTSOptions>;
  private agent: http.Agent;

  constructor(opts: KokoroTTSOptions) {
    const sampleRate = opts.sampleRate ?? 24_000;
    super(sampleRate, NUM_CHANNELS, { streaming: true });
    if (!opts.apiKey) throw new Error("KokoroDeepInfraTTS needs a DeepInfra API key (DEEPINFRA_API_KEY).");
    this.opts = { speed: 1, maxParallel: 2, ...opts, baseUrl: opts.baseUrl.replace(/\/$/, ""), sampleRate };
    const agentOpts: http.AgentOptions = { keepAlive: true, keepAliveMsecs: 30_000, maxSockets: 8, maxFreeSockets: 4 };
    this.agent = this.isHttps ? new https.Agent(agentOpts) : new http.Agent(agentOpts);
  }

  get model(): string {
    return this.opts.model;
  }

  get provider(): string {
    return "deepinfra";
  }

  get voice(): string {
    return this.opts.voice;
  }

  /** How many sentences of one streamed reply may be in flight at once. */
  get maxParallel(): number {
    return Math.max(1, this.opts.maxParallel);
  }

  private get isHttps(): boolean {
    return this.opts.baseUrl.startsWith("https:");
  }

  updateOptions(opts: Partial<Pick<KokoroTTSOptions, "voice" | "speed" | "model">>) {
    this.opts = { ...this.opts, ...opts };
  }

  synthesize(text: string, connOptions?: APIConnectOptions, abortSignal?: AbortSignal): tts.ChunkedStream {
    return new KokoroChunkedStream(this, text, connOptions, abortSignal);
  }

  stream(options?: { connOptions?: APIConnectOptions }): tts.SynthesizeStream {
    return new KokoroSynthesizeStream(this, options?.connOptions);
  }

  /**
   * Opens the keep-alive TLS connection ahead of the first reply with a cheap GET (the answer is ignored), so the
   * first sentence only pays for synthesis. Never throws.
   */
  prewarm(): void {
    const req = this.transport().request(`${this.opts.baseUrl}/models`, { method: "GET", agent: this.agent, headers: { Authorization: `Bearer ${this.opts.apiKey}` }, timeout: 5_000 }, (res) => res.resume());
    req.on("timeout", () => req.destroy());
    req.on("error", () => {});
    req.end();
  }

  async close(): Promise<void> {
    this.agent.destroy();
    await super.close();
  }

  private transport(): typeof http | typeof https {
    return this.isHttps ? https : http;
  }

  /**
   * @internal One speech request. Calls `onAudio` with raw PCM16 as it arrives and resolves when the body ends.
   * `timeoutMs` bounds the wait for the response headers and any later gap between chunks.
   */
  _request(text: string, timeoutMs: number, signal: AbortSignal, onAudio: (pcm: Buffer) => void): Promise<void> {
    const { apiKey, baseUrl, model, voice, speed, sampleRate } = this.opts;
    const body = JSON.stringify({ model, input: text, voice, response_format: "pcm", speed });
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
        `${baseUrl}/audio/speech`,
        {
          method: "POST",
          agent: this.agent,
          timeout: timeoutMs,
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", Accept: "audio/pcm", "Content-Length": Buffer.byteLength(body) },
        },
        (res) => {
          const status = res.statusCode ?? 0;
          const requestId = header(res.headers["x-request-id"]) ?? header(res.headers["x-deepinfra-request-id"]) ?? null;
          if (status < 200 || status >= 300) {
            const chunks: Buffer[] = [];
            let size = 0;
            res.on("data", (c: Buffer) => {
              if (size < MAX_ERROR_BODY) chunks.push(c);
              size += c.length;
            });
            res.on("end", () => {
              const raw = Buffer.concat(chunks).toString("utf8").slice(0, MAX_ERROR_BODY);
              finish(new APIStatusError({ message: `DeepInfra ${model} HTTP ${status}: ${raw || res.statusMessage}`, options: { statusCode: status, requestId, body: parseBody(raw) } }));
            });
            res.on("error", (e) => finish(new APIConnectionError({ message: `DeepInfra ${model}: ${e.message}` })));
            return;
          }
          const pcm = new PcmReader(sampleRate);
          res.on("data", (c: Buffer) => {
            if (settled) return;
            try {
              const out = pcm.push(c);
              if (out.length) onAudio(out);
            } catch (e) {
              req.destroy();
              finish(e);
            }
          });
          res.on("end", () => {
            const tail = pcm.end();
            if (!settled && tail.length) onAudio(tail);
            finish();
          });
          res.on("aborted", () => finish(new APIConnectionError({ message: `DeepInfra ${model} closed mid-response` })));
          res.on("error", (e) => finish(new APIConnectionError({ message: `DeepInfra ${model}: ${e.message}` })));
        },
      );
      req.on("timeout", () => {
        req.destroy();
        finish(new APITimeoutError({ message: `DeepInfra ${model} timed out after ${timeoutMs} ms` }));
      });
      req.on("error", (e) => finish(signal.aborted ? undefined : new APIConnectionError({ message: `DeepInfra ${model}: ${e.message}` })));
      signal.addEventListener("abort", onAbort, { once: true });
      req.end(body);
    });
  }
}

function header(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

function parseBody(raw: string): object | null {
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === "object" ? v : { text: raw };
  } catch {
    return raw ? { text: raw } : null;
  }
}

/** Passes raw PCM16 through; if the stream starts with a RIFF/WAV header, strips it and checks its sample rate. */
class PcmReader {
  private head: Buffer | null = Buffer.alloc(0);

  constructor(private sampleRate: number) {}

  push(chunk: Buffer): Buffer {
    if (!this.head) return chunk;
    this.head = Buffer.concat([this.head, chunk]);
    if (this.head.length < 12) return Buffer.alloc(0);
    if (this.head.toString("ascii", 0, 4) !== "RIFF") return this.release(0);
    // Walk the chunks to "data"; wait for more bytes if the header is split.
    let off = 12;
    while (off + 8 <= this.head.length) {
      const id = this.head.toString("ascii", off, off + 4);
      const size = this.head.readUInt32LE(off + 4);
      if (id === "fmt " && off + 16 <= this.head.length) {
        const rate = this.head.readUInt32LE(off + 12);
        const bits = off + 24 <= this.head.length ? this.head.readUInt16LE(off + 22) : 16;
        if (rate !== this.sampleRate || bits !== 16) {
          throw new APIError(`Kokoro returned ${rate} Hz / ${bits}-bit audio, expected ${this.sampleRate} Hz / 16-bit`, { retryable: false });
        }
      }
      if (id === "data") return this.release(off + 8);
      off += 8 + size;
    }
    return Buffer.alloc(0);
  }

  end(): Buffer {
    return this.head ? this.release(0) : Buffer.alloc(0);
  }

  private release(from: number): Buffer {
    const out = this.head!.subarray(from);
    this.head = null;
    return out;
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

/** One-shot synthesis (`session.say` with a fixed sentence): one request, audio forwarded as it arrives. */
class KokoroChunkedStream extends tts.ChunkedStream {
  label = "deepinfra.KokoroTTS.ChunkedStream";
  private owner: KokoroDeepInfraTTS;
  private timeoutMs: number;

  constructor(owner: KokoroDeepInfraTTS, text: string, connOptions?: APIConnectOptions, abortSignal?: AbortSignal) {
    super(text, owner, connOptions, abortSignal);
    this.owner = owner;
    this.timeoutMs = connOptions?.timeoutMs ?? 10_000;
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

  constructor(owner: KokoroDeepInfraTTS, text: string, timeoutMs: number, signal: AbortSignal) {
    this.done = owner._request(text, timeoutMs, signal, (pcm) => (this.sink ? this.sink(pcm) : this.chunks.push(pcm)));
    // Errors are surfaced when the job is played; don't let an unplayed job's rejection go unhandled.
    this.done.catch(() => {});
  }

  /** Flushes what was buffered, then forwards live until the request ends. */
  async play(sink: (pcm: Buffer) => void): Promise<void> {
    for (const c of this.chunks) sink(c);
    this.chunks = [];
    this.sink = sink;
    await this.done;
  }
}

/**
 * Streaming synthesis for LLM output: text is split into sentences locally; each sentence is requested as soon as it
 * is complete (up to `maxParallel` at once) and played strictly in order. One stream is one segment.
 */
class KokoroSynthesizeStream extends tts.SynthesizeStream {
  label = "deepinfra.KokoroTTS.SynthesizeStream";
  private owner: KokoroDeepInfraTTS;

  constructor(owner: KokoroDeepInfraTTS, connOptions?: APIConnectOptions) {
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
    // A failed sentence cancels the ones requested after it.
    const local = new AbortController();
    const onAbort = () => local.abort();
    signal.addEventListener("abort", onAbort, { once: true });
    const maxParallel = this.owner.maxParallel;

    const pumpInput = (async () => {
      for await (const item of this.input) {
        if (item === KokoroSynthesizeStream.FLUSH_SENTINEL) tokenizer.flush();
        else tokenizer.pushText(item);
      }
      tokenizer.endInput();
    })();

    const pending: SentenceJob[] = [];
    let inputDone = false;
    let wake: (() => void) | null = null;
    const notify = () => {
      wake?.();
      wake = null;
    };
    // Starts requests as sentences complete, never more than maxParallel ahead of the one playing.
    let slots = maxParallel;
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
          pending.push(new SentenceJob(this.owner, text, this.connOptions.timeoutMs, local.signal));
          notify();
        }
      } finally {
        inputDone = true;
        notify();
      }
    })();

    try {
      for (;;) {
        const job = pending.shift();
        if (!job) {
          if (inputDone) break;
          await new Promise<void>((r) => (wake = r));
          continue;
        }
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
      if (!this.queue.closed) this.queue.put(KokoroSynthesizeStream.END_OF_STREAM);
    } catch (e) {
      if (signal.aborted) return;
      throw noRetryAfterAudio(e, out.emitted);
    } finally {
      local.abort();
      const f = freeSlot as (() => void) | null;
      f?.();
      signal.removeEventListener("abort", onAbort);
      tokenizer.close();
      producer.catch(() => {});
      // Not awaited: after a failure the input may stay open until the LLM finishes; it ends when the stream closes.
      pumpInput.catch(() => {});
    }
  }
}

/** Kokoro TTS with key, endpoint, model and voice from `agentConfig().kokoro()` (env); pass only what differs. */
export function kokoroTTS(opts: Partial<KokoroTTSOptions> = {}): tts.TTS {
  const complete = opts.apiKey && opts.baseUrl && opts.model && opts.voice;
  const defaults = complete ? { apiKey: "", baseUrl: "", model: "", voice: "" } : agentConfig().kokoro();
  return new KokoroDeepInfraTTS({ ...defaults, ...opts });
}
