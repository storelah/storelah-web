/**
 * Qwen realtime text-to-speech (Model Studio `qwen3-tts-flash-realtime`) as a LiveKit `tts.TTS`.
 *
 * Protocol (https://www.alibabacloud.com/help/en/model-studio/qwen-tts-realtime-client-events and
 * …/qwen-tts-realtime-server-events): connect to `wss://<host>/api-ws/v1/realtime?model=…`, send `session.update`
 * (voice, `mode`, `response_format: pcm`, `sample_rate`), then per utterance `input_text_buffer.append` +
 * `input_text_buffer.commit`; the server answers `response.created`, a run of `response.audio.delta` (base64 PCM16 mono)
 * and `response.done`.
 *
 * Why a warm, reused socket: one session accepts any number of commits, each answered by its own response in commit
 * order (verified 2026-10-05: three back-to-back commits came back as three ordered responses on one socket). Opening
 * a socket and configuring the session costs ~400-500 ms from Malaysia/Singapore; on a warm socket the first audio of a
 * short confirmation arrives ~250-330 ms after the commit. So sockets live in a `ConnectionPool`, already configured,
 * and are re-opened in the background while the agent is in use (the server drops a session after 60 s idle).
 *
 * `commit` mode rather than `server_commit`: in commit mode the client decides the segments, so the number of
 * `response.done` events to wait for is known exactly, and a sentence is spoken as soon as it is committed instead of
 * when the server's own buffering decides.
 *
 * Limits: a session can't be reconfigured once started (a second `session.update` is answered with an error and the
 * socket closes), so a voice change invalidates the pool. There is no documented way to cancel a response, so an
 * interrupted synthesis closes its socket rather than returning it to the pool with audio still in flight.
 */
import { APIConnectionError, APIError, AudioByteStream, ConnectionPool, shortuuid, tokenize, tts, type APIConnectOptions } from "@livekit/agents";
import type { AudioFrame } from "@livekit/rtc-node";
import type { WebSocket } from "ws";
import { configureSession, connectRealtime, errorFromEvent, EventReader, safeClose, sendEvent } from "./dashscope-ws";

export type QwenTTSOptions = {
  apiKey: string;
  /** HTTPS base URL of Model Studio, e.g. https://dashscope-intl.aliyuncs.com (DASHSCOPE_BASE_URL). */
  baseUrl: string;
  /** e.g. qwen3-tts-flash-realtime. */
  model: string;
  /** System voice, e.g. Cherry. */
  voice: string;
  /**
   * `language_type`: "Auto" (default) lets the model pick pronunciation per segment, which is what mixed Malay/English
   * needs; Malay is not in the documented list, so naming a language would only help single-language English output.
   */
  languageType?: string;
  /** Output rate; the Qwen3-TTS realtime series supports 8000, 16000, 24000 and 48000. Default 24000. */
  sampleRate?: number;
  /** After the last synthesis, keep re-opening a warm socket for this long when the server idles one out. Default 5 min; 0 disables. */
  keepWarmMs?: number;
};

const NUM_CHANNELS = 1;
/** The server closes a session after 60 s without a task; anything older than this is replaced instead of reused. */
const MAX_IDLE_SESSION_MS = 50_000;

type Conn = { ws: WebSocket; reader: EventReader };

export class QwenRealtimeTTS extends tts.TTS {
  label = "qwen.RealtimeTTS";
  private opts: Required<QwenTTSOptions>;
  private pool: ConnectionPool<Conn>;
  private closed = false;
  private lastUsedAt = 0;

  constructor(opts: QwenTTSOptions) {
    const sampleRate = opts.sampleRate ?? 24_000;
    super(sampleRate, NUM_CHANNELS, { streaming: true });
    if (!opts.apiKey) throw new Error("QwenRealtimeTTS needs a DashScope API key (DASHSCOPE_API_KEY).");
    this.opts = { languageType: "Auto", keepWarmMs: 5 * 60_000, ...opts, sampleRate };
    this.pool = new ConnectionPool<Conn>({
      connectCb: (timeoutMs) => this.connect(timeoutMs),
      closeCb: async (conn) => safeClose(conn.ws),
      maxSessionDuration: MAX_IDLE_SESSION_MS,
      markRefreshedOnGet: true,
    });
  }

  get model(): string {
    return this.opts.model;
  }

  get provider(): string {
    return "dashscope";
  }

  get voice(): string {
    return this.opts.voice;
  }

  /** Changing voice, model or credentials needs a new session, so pooled sockets are dropped. */
  updateOptions(opts: Partial<Omit<QwenTTSOptions, "sampleRate">>) {
    this.opts = { ...this.opts, ...opts };
    this.pool.invalidate();
  }

  synthesize(text: string, connOptions?: APIConnectOptions, abortSignal?: AbortSignal): tts.ChunkedStream {
    return new QwenChunkedStream(this, text, connOptions, abortSignal);
  }

  stream(options?: { connOptions?: APIConnectOptions }): tts.SynthesizeStream {
    return new QwenSynthesizeStream(this, options?.connOptions);
  }

  /** Opens and configures a session ahead of the first sentence, so the first reply only pays for synthesis. */
  prewarm(): void {
    this.lastUsedAt = Date.now();
    this.pool.prewarm();
  }

  async releaseIdleConnections(): Promise<void> {
    this.lastUsedAt = 0;
    await this.pool.releaseIdle();
  }

  async close(): Promise<void> {
    this.closed = true;
    await this.pool.close();
    await super.close();
  }

  /** @internal Runs one request on a pooled session; the socket goes back to the pool only if the request finished cleanly. */
  async _withSession<R>(fn: (conn: Conn) => Promise<R>, timeoutMs: number, signal: AbortSignal): Promise<R> {
    this.lastUsedAt = Date.now();
    try {
      return await this.pool.withConnection(fn, { timeout: timeoutMs, signal });
    } finally {
      this.lastUsedAt = Date.now();
    }
  }

  /** Connects and waits for `session.updated`, so a pooled socket is ready to take text immediately. */
  private async connect(timeoutMs: number): Promise<Conn> {
    const { apiKey, baseUrl, model, voice, languageType, sampleRate } = this.opts;
    const ws = await connectRealtime({ apiKey, baseUrl, model, timeoutMs });
    const reader = new EventReader(ws);
    const conn: Conn = { ws, reader };
    try {
      await configureSession(ws, reader, model, { voice, mode: "commit", language_type: languageType, response_format: "pcm", sample_rate: sampleRate }, timeoutMs);
    } catch (e) {
      safeClose(ws);
      throw e;
    }
    if (this.closed) {
      safeClose(ws);
      throw new APIConnectionError({ message: "QwenRealtimeTTS is closed", options: { retryable: false } });
    }
    ws.on("close", () => {
      this.pool.remove(conn);
      // Idle sessions are closed by the server after 60 s; re-open one while the agent is still in use.
      const keepWarm = this.opts.keepWarmMs > 0 && Date.now() - this.lastUsedAt < this.opts.keepWarmMs;
      if (!this.closed && keepWarm) setTimeout(() => !this.closed && this.pool.prewarm(), 250);
    });
    return conn;
  }
}

/**
 * Sends each sentence as append + commit and forwards audio until every committed sentence has its `response.done`.
 * `sentences` may still be producing when audio starts (streaming input). Returns when everything sent was spoken.
 */
async function speak(
  model: string,
  conn: Conn,
  sentences: AsyncIterable<string> | Iterable<string>,
  hooks: { onSend: () => void; onAudio: (pcm: Buffer) => void },
): Promise<void> {
  let committed = 0;
  let done = 0;
  let sendError: unknown = null;
  const sender = (async () => {
    try {
      for await (const raw of sentences) {
        const text = raw.trim();
        // An empty commit is an error that closes the session.
        if (!text) continue;
        hooks.onSend();
        sendEvent(conn.ws, { type: "input_text_buffer.append", text });
        sendEvent(conn.ws, { type: "input_text_buffer.commit" });
        committed++;
      }
    } catch (e) {
      sendError = e;
    } finally {
      conn.reader.inject({ type: "local.input_done" });
    }
  })();

  let inputDone = false;
  for await (const ev of conn.reader) {
    switch (ev.type) {
      case "response.audio.delta":
        if (typeof ev.delta === "string" && ev.delta) hooks.onAudio(Buffer.from(ev.delta, "base64"));
        break;
      case "response.done":
        done++;
        break;
      case "local.input_done":
        inputDone = true;
        break;
      case "error":
        throw errorFromEvent(model, ev);
    }
    if (sendError) throw sendError;
    if (inputDone && done >= committed) break;
  }
  await sender;
  if (sendError) throw sendError;
  if (!inputDone || done < committed) {
    throw new APIConnectionError({ message: `DashScope ${model} closed mid-synthesis (code ${conn.reader.closeCode ?? "?"})` });
  }
}

/** Once audio has been handed downstream a retry would speak it twice, so later failures are reported as final. */
function noRetryAfterAudio(e: unknown, emittedAudio: boolean): unknown {
  if (emittedAudio && e instanceof APIError && e.retryable) return new APIError(e.message, { retryable: false });
  return e;
}

/** Turns PCM chunks into frames, holding back the latest so the very last one can be marked `final`. */
class FrameEmitter {
  private bstream: AudioByteStream;
  private last: AudioFrame | undefined;
  emitted = false;

  constructor(
    sampleRate: number,
    private put: (frame: AudioFrame, final: boolean) => void,
  ) {
    // 20 ms frames: what LiveKit's audio source plays out smoothly; smaller than one delta, so no added delay.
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

/** One-shot synthesis (`session.say` with a fixed sentence): the whole text in one commit on a warm session. */
class QwenChunkedStream extends tts.ChunkedStream {
  label = "qwen.RealtimeTTS.ChunkedStream";
  private owner: QwenRealtimeTTS;
  private timeoutMs: number;

  constructor(owner: QwenRealtimeTTS, text: string, connOptions?: APIConnectOptions, abortSignal?: AbortSignal) {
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
    try {
      await this.owner._withSession(
        async (conn) => {
          try {
            await speak(this.owner.model, conn, [this.inputText], { onSend: () => {}, onAudio: (pcm) => out.write(pcm) });
          } catch (e) {
            if (signal.aborted) return; // withConnection already rejected; don't leave an unhandled rejection behind
            throw e;
          }
        },
        this.timeoutMs,
        signal,
      );
      out.finish();
    } catch (e) {
      if (signal.aborted) return;
      throw noRetryAfterAudio(e, out.emitted);
    }
  }
}

/**
 * Streaming synthesis for LLM output: text is split into sentences locally and each sentence is committed as soon as
 * it is complete, so speech starts after the first sentence instead of the whole reply. One stream is one segment.
 */
class QwenSynthesizeStream extends tts.SynthesizeStream {
  label = "qwen.RealtimeTTS.SynthesizeStream";
  private owner: QwenRealtimeTTS;

  constructor(owner: QwenRealtimeTTS, connOptions?: APIConnectOptions) {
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

    const pumpInput = (async () => {
      for await (const item of this.input) {
        if (item === QwenSynthesizeStream.FLUSH_SENTINEL) tokenizer.flush();
        else tokenizer.pushText(item);
      }
      tokenizer.endInput();
    })();
    async function* sentences() {
      for await (const ev of tokenizer) yield ev.token;
    }

    try {
      await this.owner._withSession(
        async (conn) => {
          try {
            await speak(this.owner.model, conn, sentences(), { onSend: () => this.markStarted(), onAudio: (pcm) => out.write(pcm) });
          } catch (e) {
            if (signal.aborted) return;
            throw e;
          }
        },
        this.connOptions.timeoutMs,
        signal,
      );
      out.finish();
      if (!this.queue.closed) this.queue.put(QwenSynthesizeStream.END_OF_STREAM);
    } catch (e) {
      if (signal.aborted) return;
      throw noRetryAfterAudio(e, out.emitted);
    } finally {
      tokenizer.close();
      // Not awaited: after a failure the input may stay open until the LLM finishes; it ends when the stream closes.
      pumpInput.catch(() => {});
    }
  }
}
