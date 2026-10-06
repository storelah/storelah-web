/**
 * Qwen realtime speech-to-text (Model Studio `qwen3-asr-flash-realtime`) as a LiveKit `stt.STT`.
 *
 * Protocol (https://www.alibabacloud.com/help/en/model-studio/qwen-asr-realtime-client-events and
 * …/qwen-asr-realtime-server-events): connect to `wss://<host>/api-ws/v1/realtime?model=…`, send `session.update`
 * (16 kHz PCM, `input_audio_transcription.corpus.text`, `turn_detection`), stream `input_audio_buffer.append` (base64
 * PCM16 mono) and end with `session.finish`. The server answers per utterance: `input_audio_buffer.speech_started`,
 * `conversation.item.input_audio_transcription.text` (confirmed `text` + provisional `stash`, sent as the words come),
 * `input_audio_buffer.speech_stopped`, then `conversation.item.input_audio_transcription.completed` with the final
 * transcript, its `language` and `usage.duration`.
 *
 * Segmentation: the server's VAD cuts the audio into utterances and each becomes one FINAL_TRANSCRIPT. The agent
 * session decides when the user's turn is over (Silero VAD + LiveKit turn detector) and joins the finals of that turn,
 * so short server segments ("Then." on a breath) are harmless while a short silence window gets each final out
 * ~200 ms after the speaker pauses, which is what the turn's end-of-speech latency waits on. Default preset is the
 * documented "low latency" one (threshold 0.0, 400 ms).
 *
 * Language: not set, so Malay/English code-switching is auto-detected; each final carries the detected language.
 *
 * Vocabulary: `corpus.text` biases recognition toward the user's own app and table names, written as one sentence
 * ("Names the speaker may say: A, B, C.", the web path's wording) and capped at `vocabularyMaxChars` (400 by default:
 * Model Studio's context guidance for its newer ASR models allows 400 characters a turn; the 10,000-token corpus limit
 * is not a recommended size). On noise or echo the model sometimes returns this hint as the transcript (2026-10-06:
 * "Car Maintenance Log, Maintenance Logs, Daily Spending Tracker, …"), so every transcript goes through
 * stripVocabularyEcho (src/lib/ingest/vocab-echo.ts) before it is emitted, and one that was nothing but the hint is not
 * emitted at all. `transcriptFilter` (the session's echo and noise filter) then decides whether the rest is emitted:
 * a dropped final never reaches the framework, so it neither interrupts the agent nor becomes a turn. A session cannot be
 * reconfigured once audio has flowed (a second `session.update` is answered "session already started" and the socket
 * is closed), so a vocabulary change opens a new session at the next pause in speech and retires the old one with
 * `session.finish`; no audio is lost in between.
 *
 * Gating (billing): DashScope bills realtime ASR per second of audio SENT ($0.00009/s international), silence included,
 * so a 1-hour session that streams the microphone continuously costs $0.32 even if the user speaks for 5 minutes. With
 * `gate` set, a local Silero VAD stream decides what is sent: while nobody speaks, audio only fills a short pre-roll ring
 * (`prerollMs`) and nothing reaches the server; on START_OF_SPEECH the pre-roll is flushed (the first syllable is
 * already in it, since Silero needs ~50 ms of speech plus a window to fire) and audio streams live; after the last
 * voiced window, `hangoverMs` of real trailing audio is still sent so the server's own VAD (400 ms of silence) sees the
 * pause and emits the final exactly as it would without the gate. While the server reports an utterance it has not yet
 * seen stop, audio keeps flowing (bounded), so a disagreement between the two VADs errs on sending. The final's latency
 * is unchanged: the trailing silence the server waits for is sent in real time either way.
 *
 * Skipped audio never reaches the server, so its `audio_*_ms` count only the audio a session received. Each session
 * keeps a map of its sent runs (server sample → stream sample) and transcripts are placed back on the stream clock.
 *
 * Idle sockets: billing is audio duration only, so an open session that receives nothing costs nothing. Measured
 * 2026-10-06 (Singapore endpoint): the server closes a session after exactly 300 s without audio (close code 1007);
 * connect + session.update takes ~120 ms warm, ~380 ms cold. So the socket simply stays open between utterances and,
 * when the server idles it out, run() reopens one at once as it does after any drop (at most 12 free reconnects an
 * hour of silence), so speech never waits for a handshake. Audio that arrives mid-reconnect waits in `pending`.
 */
import {
  APIConnectionError,
  APIError,
  AudioByteStream,
  DEFAULT_API_CONNECT_OPTIONS,
  log,
  mergeFrames,
  normalizeLanguage,
  stt,
  VADEventType,
  type APIConnectOptions,
  type AudioBuffer,
  type VADEvent,
} from "@livekit/agents";
import { AudioFrame, AudioResampler } from "@livekit/rtc-node";
import { ReadableStream, type ReadableStreamDefaultController } from "node:stream/web";
import type { WebSocket } from "ws";
import { stripVocabularyEcho } from "@/lib/ingest/vocab-echo";
import { configureSession, connectRealtime, EventReader, safeClose, sendEvent, type ServerEvent } from "./dashscope-ws";

export type QwenSTTOptions = {
  apiKey: string;
  /** HTTPS base URL of Model Studio, e.g. https://dashscope-intl.aliyuncs.com (DASHSCOPE_BASE_URL). */
  baseUrl: string;
  /** e.g. qwen3-asr-flash-realtime. */
  model: string;
  /** Words the speaker is likely to say that a general model mishears (app and table names). Sent as `corpus.text`. */
  vocabulary?: string[];
  /** Cap on `corpus.text`, in characters; names past it are left out (earlier names first). Default 400. */
  vocabularyMaxChars?: number;
  /** 16000 (default) or 8000; the API accepts no other rate, and LiveKit resamples incoming audio to it. */
  sampleRate?: 16000 | 8000;
  /** Leave unset for auto-detect (Malay/English code-switching). Otherwise one of the documented codes, e.g. "ms". */
  language?: string;
  /** Server VAD. `null` = manual mode (the stream then only transcribes on flush). */
  vad?: { threshold?: number; silenceDurationMs?: number } | null;
  /** Send audio only while the user speaks (see "Gating" above). Unset or null: stream everything, as before. */
  gate?: SttGateConfig | null;
  /** @internal Tests: opens the socket instead of DashScope (the protocol on it is unchanged). */
  connect?: (opts: { signal: AbortSignal; timeoutMs: number }) => Promise<WebSocket>;
};

/** What the gate needs from a VAD; `@livekit/agents-plugin-silero`'s VAD (already loaded in prewarm) satisfies it. */
export type GateVAD = {
  stream(): { updateInputStream(s: ReadableStream<AudioFrame>): void; close(): void; [Symbol.asyncIterator](): AsyncIterator<VADEvent> };
};

export type SttGateConfig = {
  /** A VAD instance; each STT stream opens its own VAD stream on it (one instance serves many streams). */
  vad: GateVAD;
  /** Audio kept from before speech start and sent with it, so the first syllable isn't lost. Default 500. */
  prerollMs?: number;
  /** Real audio still sent after the last voiced VAD window, so the server's 400 ms VAD can close the utterance. Default 800. */
  hangoverMs?: number;
  /** Probability at which a VAD window counts as voiced (refreshes the hangover); Silero's own default is 0.5. */
  activationThreshold?: number;
};

/** Gate defaults: see SttGateConfig. */
export const GATE_DEFAULTS = { prerollMs: 500, hangoverMs: 800, activationThreshold: 0.5 };
/** Beyond the hangover, how long audio keeps flowing while the server still reports an utterance in progress. */
const SERVER_HOLD_MAX_MS = 5_000;
/** How often (in seconds of received audio) a stream logs what it sent. */
const REPORT_EVERY_SEC = 60;

/** The documented "low latency" preset: quick finals, a breath may split an utterance (the session re-joins them). */
const DEFAULT_VAD = { threshold: 0.0, silenceDurationMs: 400 };
/** Default cap on corpus.text (see "Vocabulary" above). */
const MAX_CORPUS_CHARS = 400;
/** The corpus sentence's lead-in; stripVocabularyEcho also removes it when it leaks. */
const CORPUS_PREFIX = "Names the speaker may say: ";
/** Audio held while (re)connecting. Beyond this the oldest is dropped: stale speech is worse than none. */
const MAX_PENDING_SECONDS = 10;
/** Quiet needed before a vocabulary change moves the stream to a new session. */
const ROTATE_QUIET_MS = 1_500;

function dedupe(words: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of words) {
    const t = w.trim();
    if (t && !seen.has(t.toLowerCase())) {
      seen.add(t.toLowerCase());
      out.push(t);
    }
  }
  return out;
}

/** PCM16 bytes of a frame, mixed down to mono when it has more channels. */
function monoBytes(frame: AudioFrame): Uint8Array {
  if (frame.channels === 1) return new Uint8Array(frame.data.buffer, frame.data.byteOffset, frame.data.byteLength);
  const out = new Int16Array(frame.samplesPerChannel);
  for (let i = 0; i < frame.samplesPerChannel; i++) {
    let sum = 0;
    for (let c = 0; c < frame.channels; c++) sum += frame.data[i * frame.channels + c]!;
    out[i] = Math.round(sum / frame.channels);
  }
  return new Uint8Array(out.buffer);
}

/** A run of mono PCM16 and where it starts on the stream clock (in samples). */
export type Chunk = { at: number; pcm: Buffer };

const samplesOf = (c: Chunk) => c.pcm.byteLength / 2;

/**
 * Decides, chunk by chunk, what reaches the server. Pure bookkeeping on the stream clock (samples), so it is unit-tested
 * without a VAD model or a socket: the stream feeds it chunks (`push`) and VAD events (`onVad`, stamped with the stream
 * position at which they arrived) and sends whatever comes back, in order.
 *
 * Open while the VAD says speaking, then for `hangoverMs` after the last voiced window, then (bounded) for as long as
 * the server still reports an utterance it has not seen stop. Closed: chunks go to the pre-roll ring, oldest dropped.
 */
export class SttGate {
  private speaking = false;
  private lastVoicedAt = -Infinity;
  private preroll: Chunk[] = [];
  private prerollHeld = 0;
  private failedOpen = false;
  private readonly prerollSamples: number;
  private readonly hangoverSamples: number;
  private readonly holdSamples: number;
  private readonly threshold: number;

  constructor(
    sampleRate: number,
    opts: Omit<SttGateConfig, "vad">,
    /** True while the server has an utterance open that it has not reported stopped. */
    private readonly serverSpeaking: () => boolean = () => false,
  ) {
    const o = { ...GATE_DEFAULTS, ...opts };
    this.prerollSamples = Math.round((o.prerollMs * sampleRate) / 1000);
    this.hangoverSamples = Math.round((o.hangoverMs * sampleRate) / 1000);
    this.holdSamples = Math.round((SERVER_HOLD_MAX_MS * sampleRate) / 1000);
    this.threshold = o.activationThreshold;
  }

  /** Whether audio starting at stream sample `at` is sent. */
  isOpen(at: number): boolean {
    if (this.failedOpen || this.speaking) return true;
    const since = at - this.lastVoicedAt;
    if (since < this.hangoverSamples) return true;
    return since < this.hangoverSamples + this.holdSamples && this.serverSpeaking();
  }

  /** A new chunk: returns what to send now (the pre-roll first, when the gate just opened), or [] while closed. */
  push(c: Chunk): Chunk[] {
    if (this.isOpen(c.at)) return this.drain(c);
    this.preroll.push(c);
    this.prerollHeld += samplesOf(c);
    // Keep whole chunks covering at least prerollSamples.
    while (this.preroll.length > 1 && this.prerollHeld - samplesOf(this.preroll[0]!) >= this.prerollSamples) {
      this.prerollHeld -= samplesOf(this.preroll.shift()!);
    }
    if (this.prerollSamples === 0) this.drop();
    return [];
  }

  /**
   * A VAD event that arrived when the stream had received `now` samples. START_OF_SPEECH opens the gate and returns the
   * pre-roll to send at once; a voiced INFERENCE_DONE during speech moves the hangover; END_OF_SPEECH lets it run out.
   * Voiced windows outside speech (a click, a cough under minSpeechDuration) don't open anything: they are not speech.
   */
  onVad(ev: Pick<VADEvent, "type" | "probability" | "speaking">, now: number): Chunk[] {
    switch (ev.type) {
      case VADEventType.START_OF_SPEECH:
        this.speaking = true;
        this.lastVoicedAt = now;
        return this.drain();
      case VADEventType.INFERENCE_DONE:
        if ((this.speaking || ev.speaking) && ev.probability >= this.threshold) this.lastVoicedAt = now;
        return [];
      case VADEventType.END_OF_SPEECH:
        this.speaking = false;
        return [];
      default:
        return [];
    }
  }

  /** The VAD stopped working: send everything from now on (paying for silence beats losing speech). */
  failOpen(): Chunk[] {
    this.failedOpen = true;
    return this.drain();
  }

  private drain(c?: Chunk): Chunk[] {
    const out = this.preroll;
    this.drop();
    if (c) out.push(c);
    return out;
  }

  private drop() {
    this.preroll = [];
    this.prerollHeld = 0;
  }
}

export class QwenRealtimeSTT extends stt.STT {
  label = "qwen.RealtimeSTT";
  private opts: Omit<Required<QwenSTTOptions>, "vocabulary" | "language" | "gate" | "connect"> & { language?: string };
  private userVocabulary: string[];
  private sessionKeyterms: string[] = [];
  private streams = new Set<QwenSpeechStream>();
  /** @internal */
  readonly _gate: SttGateConfig | null;
  /** @internal */
  readonly _connect: QwenSTTOptions["connect"];
  /** Samples received from / sent to the server by every stream of this STT (at `sampleRate`). */
  private counted = { received: 0, sent: 0 };
  /**
   * Called with each utterance's final-transcript latency in ms: from the moment the speaker stopped (the server's
   * `audio_end_ms`, placed on the stream clock, which runs in real time) to the final's arrival. Includes the server
   * VAD's silence window (400 ms by default). The voice meter records it as the "asr.final" step.
   */
  onFinalLatency: ((ms: number) => void) | null = null;
  /**
   * Decides, for each transcript after the vocabulary echo is stripped, what is emitted: the text (possibly changed),
   * or null to drop it (the session's echo and noise filter, agent/session/turn-filter.ts). Unset: everything passes.
   */
  transcriptFilter: ((text: string, final: boolean) => string | null) | null = null;
  /** Called with each final whose text was (partly) the leaked vocabulary hint: what came back, and what was kept. */
  onVocabularyEcho: ((heard: string, kept: string) => void) | null = null;

  constructor(opts: QwenSTTOptions) {
    super({ streaming: true, interimResults: true, alignedTranscript: false, keyterms: true });
    if (!opts.apiKey) throw new Error("QwenRealtimeSTT needs a DashScope API key (DASHSCOPE_API_KEY).");
    this.opts = {
      apiKey: opts.apiKey,
      baseUrl: opts.baseUrl,
      model: opts.model,
      sampleRate: opts.sampleRate ?? 16_000,
      language: opts.language,
      vad: opts.vad === null ? null : { ...DEFAULT_VAD, ...opts.vad },
      vocabularyMaxChars: opts.vocabularyMaxChars ?? MAX_CORPUS_CHARS,
    };
    this.userVocabulary = dedupe(opts.vocabulary ?? []);
    this._gate = opts.gate ?? null;
    this._connect = opts.connect;
  }

  /**
   * Seconds of audio the streams received vs sent to DashScope (what is billed), summed over every stream of this STT.
   * For the turn log or the latency report; each stream also logs its own share (see QwenSpeechStream.audioUsage).
   */
  get audioUsage(): { receivedSec: number; sentSec: number } {
    return { receivedSec: this.counted.received / this.opts.sampleRate, sentSec: this.counted.sent / this.opts.sampleRate };
  }

  /** @internal Streams report their counts here as they go. */
  _count(received: number, sent: number) {
    this.counted.received += received;
    this.counted.sent += sent;
  }

  get model(): string {
    return this.opts.model;
  }

  get provider(): string {
    return "dashscope";
  }

  /** The words currently sent as context: the caller's vocabulary plus the framework's session keyterms. */
  get vocabulary(): string[] {
    return dedupe([...this.userVocabulary, ...this.sessionKeyterms]);
  }

  /**
   * Replaces the vocabulary (e.g. after the user's schema snapshot reloads). Open streams switch to a new session at
   * the next pause in speech; nothing in flight is cut.
   */
  updateVocabulary(words: string[]): void {
    this.userVocabulary = dedupe(words);
    this.applyVocabulary();
  }

  /** @internal LiveKit's session-level keyterms (AgentSession `keyterms`), merged with ours. */
  override _updateSessionKeyterms(keyterms: string[]): void {
    this.sessionKeyterms = dedupe(keyterms);
    this.applyVocabulary();
  }

  /** @internal The `corpus.text` for a new session, or undefined when there is no vocabulary. */
  _corpusText(): string | undefined {
    const max = this.opts.vocabularyMaxChars;
    let text = "";
    for (const w of this.vocabulary) {
      const next = text ? `${text}, ${w}` : `${CORPUS_PREFIX}${w}`;
      if (next.length + 1 > max) break;
      text = next;
    }
    return text ? `${text}.` : undefined;
  }

  /** @internal The session.update body shared by streaming and one-shot recognition. */
  _session(manual: boolean): Record<string, unknown> {
    const corpus = this._corpusText();
    const vad = manual ? null : this.opts.vad;
    return {
      modalities: ["text"],
      input_audio_format: "pcm",
      sample_rate: this.opts.sampleRate,
      input_audio_transcription: { ...(this.opts.language ? { language: this.opts.language } : {}), ...(corpus ? { corpus: { text: corpus } } : {}) },
      turn_detection: vad ? { type: "server_vad", threshold: vad.threshold, silence_duration_ms: vad.silenceDurationMs } : null,
    };
  }

  /** @internal */
  _connection() {
    return { apiKey: this.opts.apiKey, baseUrl: this.opts.baseUrl, model: this.opts.model, sampleRate: this.opts.sampleRate, language: this.opts.language };
  }

  private applyVocabulary() {
    const corpus = this._corpusText();
    for (const s of this.streams) {
      if (s.isClosed) this.streams.delete(s);
      else s._setCorpus(corpus);
    }
  }

  stream(options?: { connOptions?: APIConnectOptions }): QwenSpeechStream {
    const s = new QwenSpeechStream(this, options?.connOptions ?? DEFAULT_API_CONNECT_OPTIONS, () => this.streams.delete(s));
    this.streams.add(s);
    return s;
  }

  /**
   * One-shot recognition of a finished clip over the same realtime endpoint in manual mode: append everything, commit,
   * `session.finish`, and join the transcripts that come back. Used by the framework when it has a buffer, not a stream.
   */
  protected async _recognize(buffer: AudioBuffer, abortSignal?: AbortSignal): Promise<stt.SpeechEvent> {
    const { apiKey, baseUrl, model, sampleRate, language } = this._connection();
    let frame = mergeFrames(buffer);
    if (frame.sampleRate !== sampleRate) {
      const resampler = new AudioResampler(frame.sampleRate, sampleRate, frame.channels);
      frame = mergeFrames([...resampler.push(frame), ...resampler.flush()]);
      resampler.close();
    }
    const pcm = Buffer.from(monoBytes(frame));
    const timeoutMs = DEFAULT_API_CONNECT_OPTIONS.timeoutMs;
    const ws = await connectRealtime({ apiKey, baseUrl, model, timeoutMs, signal: abortSignal });
    const reader = new EventReader(ws);
    const onAbort = () => safeClose(ws);
    abortSignal?.addEventListener("abort", onAbort, { once: true });
    try {
      await configureSession(ws, reader, model, this._session(true), timeoutMs);
      const chunk = sampleRate * 2; // one second per event; manual mode allows up to 15 MiB each
      for (let off = 0; off < pcm.length; off += chunk) sendEvent(ws, { type: "input_audio_buffer.append", audio: pcm.subarray(off, off + chunk).toString("base64") });
      if (pcm.length > 0) sendEvent(ws, { type: "input_audio_buffer.commit" });
      sendEvent(ws, { type: "session.finish" });
      const texts: string[] = [];
      let lang: string | undefined;
      for await (const ev of reader) {
        if (ev.type === "conversation.item.input_audio_transcription.completed") {
          if (typeof ev.transcript === "string" && ev.transcript.trim()) texts.push(ev.transcript.trim());
          if (typeof ev.language === "string") lang = ev.language;
        } else if (ev.type === "error") {
          throw new APIError(`DashScope ${model}: ${JSON.stringify(ev.error)}`, { retryable: false });
        } else if (ev.type === "session.finished") {
          break;
        }
      }
      if (abortSignal?.aborted) throw new APIConnectionError({ message: "recognition aborted", options: { retryable: false } });
      return {
        type: stt.SpeechEventType.FINAL_TRANSCRIPT,
        alternatives: [{ text: texts.join(" "), language: normalizeLanguage(lang ?? language ?? ""), startTime: 0, endTime: frame.samplesPerChannel / sampleRate, confidence: 1 }],
      };
    } finally {
      abortSignal?.removeEventListener("abort", onAbort);
      safeClose(ws);
    }
  }

  async close(): Promise<void> {
    for (const s of this.streams) s.close();
    this.streams.clear();
    await super.close();
  }
}

/** One realtime session (socket) of a stream. A stream has one live session, plus briefly a retiring one after a vocabulary change. */
type Session = {
  ws: WebSocket;
  reader: EventReader;
  /** Samples appended to this session: the server's audio_*_ms count these, not the stream clock. */
  sent: number;
  /** Stream position right after the last appended sample; a chunk elsewhere starts a new run. */
  nextAt: number;
  /** Runs of contiguous audio: the session's sample `sent` was stream sample `at`. Maps server times back to the stream. */
  runs: { sent: number; at: number }[];
  openedAt: number;
  finishSent: boolean;
  finished: boolean;
  /** Resolves when the socket has closed and every event was handled. */
  done: Promise<void>;
};

type Item = { session: Session; text: string; language?: string; startMs?: number; endMs?: number; stopped: boolean; stoppedAt?: number; shown?: boolean };

export class QwenSpeechStream extends stt.SpeechStream {
  label = "qwen.RealtimeSTT.SpeechStream";
  private owner: QwenRealtimeSTT;
  private onClose: () => void;
  private connOpts: APIConnectOptions;
  private sampleRate: number;
  private current: Session | null = null;
  /** Audio to send once a session is open (gated audio only once the gate let it through). */
  private pending: Chunk[] = [];
  private pendingBytes = 0;
  /** Samples handed to us so far (sent, pending, held or skipped): the stream clock. */
  private samplesQueued = 0;
  /** Samples appended to a session (what DashScope bills). */
  private samplesSent = 0;
  private nextReportAt: number;
  private reported = false;
  private items = new Map<string, Item>();
  private speaking = false;
  private inputEnded = false;
  private inputTask: Promise<void> | null = null;
  private corpus: string | undefined;
  private rotateWanted = false;
  private rotating = false;
  private rotateTimer: ReturnType<typeof setTimeout> | null = null;
  private gate: SttGate | null = null;
  private vadInput: ReadableStreamDefaultController<AudioFrame> | null = null;
  private vadStream: ReturnType<GateVAD["stream"]> | null = null;

  constructor(owner: QwenRealtimeSTT, connOptions: APIConnectOptions, onClose: () => void) {
    const sampleRate = owner._connection().sampleRate;
    // The base class resamples every pushed frame to this rate.
    super(owner, sampleRate, connOptions);
    this.owner = owner;
    this.onClose = onClose;
    this.connOpts = connOptions;
    this.sampleRate = sampleRate;
    this.corpus = owner._corpusText();
    this.nextReportAt = REPORT_EVERY_SEC * sampleRate;
    const g = owner._gate;
    if (g) this.gate = new SttGate(sampleRate, g, () => [...this.items.values()].some((i) => !i.stopped));
  }

  get isClosed(): boolean {
    return this.closed;
  }

  /** Seconds of audio this stream received vs sent to DashScope. */
  get audioUsage(): { receivedSec: number; sentSec: number } {
    return { receivedSec: this.samplesQueued / this.sampleRate, sentSec: this.samplesSent / this.sampleRate };
  }

  close(): void {
    if (this.rotateTimer) clearTimeout(this.rotateTimer);
    this.report(true);
    this.stopVad();
    super.close();
    if (this.current) safeClose(this.current.ws);
    this.onClose();
  }

  /** @internal Called by the STT when its vocabulary changes. */
  _setCorpus(corpus: string | undefined) {
    if (corpus === this.corpus) return;
    this.corpus = corpus;
    this.rotateWanted = true;
    this.scheduleRotate();
  }

  /**
   * Switches sessions only after ROTATE_QUIET_MS without speech. Switching at the first short pause cut a sentence in
   * two (the retired session finalised "To." on its own while the new one heard the rest), so it waits for the kind of
   * quiet that ends a turn; any new speech postpones it.
   */
  private scheduleRotate() {
    if (!this.rotateWanted) return;
    if (this.rotateTimer) clearTimeout(this.rotateTimer);
    this.rotateTimer = setTimeout(() => {
      this.rotateTimer = null;
      void this.maybeRotate();
    }, ROTATE_QUIET_MS);
    this.rotateTimer.unref?.();
  }

  protected async run(): Promise<void> {
    this.inputTask ??= this.forwardInput();
    const onAbort = () => {
      if (this.current) safeClose(this.current.ws);
    };
    this.abortSignal.addEventListener("abort", onAbort, { once: true });
    let failures = 0;
    try {
      while (!this.abortSignal.aborted) {
        if (!this.current) {
          if (this.inputEnded && this.pending.length === 0) return;
          try {
            this.current = await this.open();
          } catch (e) {
            if (this.abortSignal.aborted) return;
            failures++;
            if ((e instanceof APIError && !e.retryable) || failures > this.connOpts.maxRetry) {
              throw e instanceof APIError ? new APIError(e.message, { retryable: false }) : e;
            }
            log().warn({ attempt: failures, error: (e as Error).message }, "qwen STT connect failed, retrying");
            await new Promise((r) => setTimeout(r, Math.min(this.connOpts.retryIntervalMs * failures, 5_000)));
            continue;
          }
          this.flushPending(this.current);
          if (this.inputEnded) this.finish(this.current);
        }
        const session = this.current;
        await session.done;
        if (this.current === session) this.current = null; // else a vocabulary change already moved us to a new session
        if (this.inputEnded && session.finishSent && !this.current) return;
        // A session that dies right after opening is a failure, not a hiccup; count it so a bad config can't spin.
        if (Date.now() - session.openedAt < 2_000) failures++;
        else failures = 0;
        if (failures > this.connOpts.maxRetry) throw new APIConnectionError({ message: "qwen STT session keeps closing", options: { retryable: false } });
      }
    } finally {
      this.abortSignal.removeEventListener("abort", onAbort);
      this.onClose();
    }
  }

  /** Connects, configures (current corpus), and starts handling the session's events. */
  private async open(): Promise<Session> {
    const { apiKey, baseUrl, model } = this.owner._connection();
    const timeoutMs = this.connOpts.timeoutMs;
    const connect = this.owner._connect;
    const ws = connect
      ? await connect({ signal: this.abortSignal, timeoutMs })
      : await connectRealtime({ apiKey, baseUrl, model, timeoutMs, signal: this.abortSignal });
    const reader = new EventReader(ws);
    // This session is configured with the current corpus, so a rotation asked for before now is already satisfied.
    this.rotateWanted = false;
    try {
      await configureSession(ws, reader, model, this.owner._session(false), timeoutMs);
    } catch (e) {
      safeClose(ws);
      throw e;
    }
    const session: Session = { ws, reader, sent: 0, nextAt: -1, runs: [], openedAt: Date.now(), finishSent: false, finished: false, done: Promise.resolve() };
    session.done = this.consume(session);
    return session;
  }

  /**
   * Sends audio in 50 ms chunks (LiveKit frames are 10 ms; 100 JSON events a second is needless overhead). With the gate
   * on, every 10 ms frame also goes to the local VAD stream, whose events open and close the gate.
   */
  private async forwardInput(): Promise<void> {
    const bstream = new AudioByteStream(this.sampleRate, 1, this.sampleRate / 20);
    if (this.gate) this.startVad();
    for await (const item of this.input) {
      if (item === QwenSpeechStream.FLUSH_SENTINEL) {
        for (const f of bstream.flush()) this.onChunk(f);
        continue;
      }
      const mono = monoBytes(item);
      if (this.vadInput) {
        const copy = new Int16Array(mono.byteLength / 2);
        new Uint8Array(copy.buffer).set(mono);
        try {
          this.vadInput.enqueue(new AudioFrame(copy, this.sampleRate, 1, copy.length));
        } catch {
          this.vadFailed("input closed");
        }
      }
      for (const f of bstream.write(mono)) this.onChunk(f);
    }
    for (const f of bstream.flush()) this.onChunk(f);
    this.inputEnded = true;
    this.stopVad();
    this.report(true);
    if (this.current) this.finish(this.current);
  }

  /** Opens this stream's VAD stream and applies its events to the gate as they arrive. */
  private startVad() {
    const vad = this.owner._gate?.vad;
    if (!vad || !this.gate) return;
    try {
      const vs = vad.stream();
      vs.updateInputStream(new ReadableStream<AudioFrame>({ start: (c) => void (this.vadInput = c) }));
      this.vadStream = vs;
      void (async () => {
        try {
          for await (const ev of vs) {
            if (!this.gate) return;
            for (const c of this.gate.onVad(ev, this.samplesQueued)) this.enqueue(c);
          }
          if (!this.inputEnded && !this.closed) this.vadFailed("stream ended");
        } catch (e) {
          if (!this.inputEnded && !this.closed) this.vadFailed((e as Error).message);
        }
      })();
    } catch (e) {
      this.vadFailed((e as Error).message);
    }
  }

  private vadFailed(why: string) {
    if (!this.gate) return;
    log().warn({ error: why }, "qwen STT gate: VAD unavailable, sending all audio");
    for (const c of this.gate.failOpen()) this.enqueue(c);
    this.vadInput = null;
  }

  private stopVad() {
    const input = this.vadInput;
    const vs = this.vadStream;
    this.vadInput = null;
    this.vadStream = null;
    try {
      input?.close();
    } catch {
      // already closed
    }
    try {
      vs?.close();
    } catch {
      // already closed
    }
  }

  /** A 50 ms chunk on the stream clock: through the gate (if any), then to the session or the pending queue. */
  private onChunk(frame: AudioFrame) {
    if (frame.samplesPerChannel === 0) return;
    const pcm = Buffer.from(frame.data.buffer, frame.data.byteOffset, frame.data.byteLength); // copy below: buffers may be reused
    const chunk: Chunk = { at: this.samplesQueued, pcm: Buffer.from(pcm) };
    this.samplesQueued += frame.samplesPerChannel;
    this.owner._count(frame.samplesPerChannel, 0);
    for (const c of this.gate ? this.gate.push(chunk) : [chunk]) this.enqueue(c);
    if (this.samplesQueued >= this.nextReportAt) {
      this.nextReportAt += REPORT_EVERY_SEC * this.sampleRate;
      this.report(false);
    }
  }

  /** `[stt] sent 42.1 s of 600.0 s (7%)`: periodically and once when the stream ends. */
  private report(final: boolean) {
    if (this.reported) return;
    if (final) this.reported = true;
    if (final && this.samplesQueued === 0) return;
    const { receivedSec, sentSec } = this.audioUsage;
    const pct = receivedSec > 0 ? Math.round((sentSec / receivedSec) * 100) : 0;
    console.log(`[stt] sent ${sentSec.toFixed(1)} s of ${receivedSec.toFixed(1)} s (${pct}%)${final ? "" : " so far"}`);
  }

  private enqueue(c: Chunk) {
    const s = this.current;
    if (s && !s.finishSent && this.pending.length === 0 && this.append(s, c)) return;
    this.pending.push(c);
    this.pendingBytes += c.pcm.byteLength;
    const max = MAX_PENDING_SECONDS * this.sampleRate * 2;
    while (this.pendingBytes > max && this.pending.length > 1) this.pendingBytes -= this.pending.shift()!.pcm.byteLength;
  }

  /** Appends one chunk to a session; false when the socket is gone (the caller keeps the chunk for the next session). */
  private append(s: Session, c: Chunk): boolean {
    try {
      sendEvent(s.ws, { type: "input_audio_buffer.append", audio: c.pcm.toString("base64") });
    } catch {
      return false;
    }
    const n = samplesOf(c);
    if (c.at !== s.nextAt) s.runs.push({ sent: s.sent, at: c.at });
    s.sent += n;
    s.nextAt = c.at + n;
    this.samplesSent += n;
    this.owner._count(0, n);
    return true;
  }

  private flushPending(s: Session) {
    while (this.pending.length > 0) {
      const chunk = this.pending[0]!;
      if (!this.append(s, chunk)) return; // socket closed: run() reconnects and sends the rest
      this.pending.shift();
      this.pendingBytes -= chunk.pcm.byteLength;
    }
  }

  /** Stream time (seconds, before startTimeOffset) of a server time, which counts only the audio this session received. */
  private streamSec(s: Session, serverMs: number): number {
    const x = (serverMs / 1000) * this.sampleRate;
    let run = s.runs[0] ?? { sent: 0, at: 0 };
    for (const r of s.runs) {
      if (r.sent <= x) run = r;
      else break;
    }
    return (run.at + (x - run.sent)) / this.sampleRate;
  }

  private finish(s: Session) {
    if (s.finishSent) return;
    s.finishSent = true;
    try {
      sendEvent(s.ws, { type: "session.finish" });
    } catch {
      return; // already closed; nothing left to finalize
    }
    // session.finished normally follows within a second; don't let a silent server hold the stream open.
    setTimeout(() => safeClose(s.ws), 10_000).unref?.();
  }

  /**
   * Opens a session with the new corpus at a pause (no utterance in progress), moves the audio to it and retires the
   * old one with session.finish so anything it already heard is still transcribed.
   */
  private async maybeRotate() {
    if (!this.rotateWanted || this.rotating || this.inputEnded || this.closed || !this.current || this.hasOpenItems()) return;
    this.rotating = true;
    this.rotateWanted = false;
    try {
      const next = await this.open();
      const old = this.current;
      if (!old || this.closed) {
        safeClose(next.ws);
        return;
      }
      this.current = next;
      this.flushPending(next);
      this.finish(old);
      log().info({ words: this.owner.vocabulary.length }, "qwen STT moved to a new session for the updated vocabulary");
    } catch (e) {
      // The old session keeps working; the new corpus applies at the next reconnect.
      this.rotateWanted = true;
      log().warn({ error: (e as Error).message }, "qwen STT could not open a session for the new vocabulary");
    } finally {
      this.rotating = false;
    }
  }

  private hasOpenItems(): boolean {
    return this.items.size > 0;
  }

  private async consume(s: Session): Promise<void> {
    for await (const ev of s.reader) this.handle(s, ev);
    // Utterances this session never finished (socket dropped mid-sentence): keep what was heard rather than lose it.
    for (const [id, item] of this.items) {
      if (item.session !== s) continue;
      if (item.text.trim()) this.emitTranscript(stt.SpeechEventType.FINAL_TRANSCRIPT, id, item, item.text);
      this.items.delete(id);
    }
    this.maybeEndOfSpeech();
  }

  private handle(s: Session, ev: ServerEvent) {
    const id = typeof ev.item_id === "string" ? ev.item_id : "";
    switch (ev.type) {
      case "input_audio_buffer.speech_started": {
        this.items.set(id, { session: s, text: "", startMs: num(ev.audio_start_ms), stopped: false });
        if (this.rotateTimer) this.scheduleRotate();
        if (!this.speaking) {
          this.speaking = true;
          this.put({ type: stt.SpeechEventType.START_OF_SPEECH });
        }
        break;
      }
      case "input_audio_buffer.speech_stopped": {
        const item = this.items.get(id);
        if (item) {
          item.stopped = true;
          item.endMs = num(ev.audio_end_ms);
          item.stoppedAt = Date.now();
        }
        break;
      }
      case "conversation.item.input_audio_transcription.text": {
        const item = this.itemFor(s, id);
        // `text` is the confirmed prefix, `stash` the provisional rest; together they are the current hypothesis.
        const text = `${str(ev.text)}${str(ev.stash)}`;
        if (typeof ev.language === "string") item.language = ev.language;
        if (text.trim() && text !== item.text) {
          item.text = text;
          this.emitTranscript(stt.SpeechEventType.INTERIM_TRANSCRIPT, id, item, text);
        }
        break;
      }
      case "conversation.item.input_audio_transcription.completed": {
        const item = this.itemFor(s, id);
        if (typeof ev.language === "string") item.language = ev.language;
        const transcript = str(ev.transcript).trim();
        if (transcript) {
          this.emitTranscript(stt.SpeechEventType.FINAL_TRANSCRIPT, id, item, transcript, ev.emotion);
          this.reportFinalLatency(s, item);
        }
        const usage = (ev.usage ?? {}) as { duration?: number; input_tokens?: number; output_tokens?: number };
        this.put({
          type: stt.SpeechEventType.RECOGNITION_USAGE,
          requestId: id,
          recognitionUsage: { audioDuration: usage.duration ?? 0, inputTokens: usage.input_tokens, outputTokens: usage.output_tokens },
        });
        this.items.delete(id);
        this.maybeEndOfSpeech();
        this.scheduleRotate();
        break;
      }
      case "conversation.item.input_audio_transcription.failed": {
        const item = this.items.get(id);
        log().warn({ error: ev.error }, "qwen STT failed to transcribe an utterance");
        if (item?.text.trim()) this.emitTranscript(stt.SpeechEventType.FINAL_TRANSCRIPT, id, item, item.text);
        this.items.delete(id);
        this.maybeEndOfSpeech();
        this.scheduleRotate();
        break;
      }
      case "session.finished":
        s.finished = true;
        safeClose(s.ws);
        break;
      case "error":
        // The server closes the socket after a fatal error; run() reconnects (and gives up if it keeps happening).
        log().warn({ error: ev.error }, "qwen STT session error");
        break;
    }
  }

  private itemFor(s: Session, id: string): Item {
    let item = this.items.get(id);
    if (!item) {
      item = { session: s, text: "", stopped: false };
      this.items.set(id, item);
    }
    return item;
  }

  /**
   * End of speech → final transcript, in ms (see QwenRealtimeSTT.onFinalLatency). The stream clock counts every sample
   * handed to the stream (sent or gated) and frames arrive in real time, so "now" on it minus the utterance's end is
   * how long ago the speaker stopped. Without an end position, the wall time since speech_stopped (a lower bound).
   */
  private reportFinalLatency(s: Session, item: Item) {
    const report = this.owner.onFinalLatency;
    if (!report) return;
    try {
      let ms: number | null = null;
      if (item.endMs !== undefined) ms = (this.samplesQueued / this.sampleRate - this.streamSec(s, item.endMs)) * 1000;
      else if (item.stoppedAt !== undefined) ms = Date.now() - item.stoppedAt;
      if (ms !== null && Number.isFinite(ms) && ms >= 0 && ms < 60_000) report(Math.round(ms));
    } catch {
      // Timing is diagnostics only; it never affects the transcript.
    }
  }

  /** END_OF_SPEECH after the last open utterance has its final, so "end of speech" always follows its transcript. */
  private maybeEndOfSpeech() {
    if (this.speaking && this.items.size === 0) {
      this.speaking = false;
      this.put({ type: stt.SpeechEventType.END_OF_SPEECH });
    }
  }

  /**
   * The text actually emitted for a transcript: the leaked vocabulary hint stripped, then the owner's filter. null when
   * nothing is left. A final that is dropped after interims of it were shown clears them with an empty interim, so the
   * framework's pending interim text (which it would otherwise append to the turn) is not left behind.
   */
  private screen(type: stt.SpeechEventType, id: string, item: Item, text: string): string | null {
    const final = type === stt.SpeechEventType.FINAL_TRANSCRIPT;
    let out: string | null = stripVocabularyEcho(text, this.owner.vocabulary);
    if (final && out !== text) {
      try {
        this.owner.onVocabularyEcho?.(text, out);
      } catch {}
      if (!out) log().info({ heard: text.slice(0, 300) }, "qwen STT returned its vocabulary hint; dropped");
    }
    if (out && this.owner.transcriptFilter) {
      try {
        out = this.owner.transcriptFilter(out, final);
      } catch (e) {
        log().warn({ error: (e as Error).message }, "qwen STT transcript filter failed; keeping the transcript");
      }
    }
    if (out) return out;
    if (final && item.shown) {
      item.shown = false;
      this.put({ type: stt.SpeechEventType.INTERIM_TRANSCRIPT, requestId: id, alternatives: [{ text: "", language: normalizeLanguage(item.language ?? ""), startTime: 0, endTime: 0, confidence: 1 }] });
    }
    return null;
  }

  private emitTranscript(type: stt.SpeechEventType, id: string, item: Item, heard: string, emotion?: unknown) {
    const text = this.screen(type, id, item, heard);
    if (text === null) return;
    if (type === stt.SpeechEventType.INTERIM_TRANSCRIPT) item.shown = true;
    const s = item.session;
    this.put({
      type,
      requestId: id,
      alternatives: [
        {
          text,
          language: normalizeLanguage(item.language ?? this.owner._connection().language ?? ""),
          startTime: item.startMs !== undefined ? this.startTimeOffset + this.streamSec(s, item.startMs) : 0,
          endTime: item.endMs !== undefined ? this.startTimeOffset + this.streamSec(s, item.endMs) : 0,
          // Qwen returns no confidence; 1 is LiveKit's convention for "not provided" (agent_activity defaults to it too).
          confidence: 1,
          ...(typeof emotion === "string" ? { metadata: { emotion } } : {}),
        },
      ],
    });
  }

  private put(ev: stt.SpeechEvent) {
    if (!this.queue.closed) this.queue.put(ev);
  }
}

function num(v: unknown): number | undefined {
  return typeof v === "number" ? v : undefined;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}
