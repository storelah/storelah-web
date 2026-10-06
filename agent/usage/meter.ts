/**
 * What one voice conversation consumes: every billed call goes to the usage queue (daily rollup, and the debug log per
 * its setting), and the meter totals and costs them itself into voice_conversations.
 *
 * One conversation = one agent session (one job). Its id is UUIDv5 of the session id, used as the usage `requestId`
 * of EVERY billed call it makes. Each call is logged with an explicit `context` (flow "ingest", the dispatch metadata's
 * user and tenant): LiveKit's event callbacks do not run inside any AsyncLocalStorage context the agent opened. Jev
 * calls go through askJev, which logs itself from currentUsage(), so the router call is wrapped in
 * `withUsageContext(meter.contextFor("decide"))`.
 *
 * What is logged, and when (the hot path only bumps counters; logModelCall is a synchronous push):
 *   llm.answer / llm.tool / llm.preemptive  one call per LLM request, as its stream ends (QwenLLM's onUsage), tokens
 *   decide                                  one call per Jev call (askJev), tokens
 *   asr                                     one call per checkpoint: seconds of audio SENT to the ASR since the last
 *                                           one (QwenRealtimeSTT.audioUsage), unit seconds; seconds heard in payload
 *   tts                                     one call per checkpoint: characters sent to the provider (turns + startup
 *                                           prewarm), unit chars; cached characters and audio played in payload, at no
 *                                           cost. Browser voice: 0 billed, characters spoken in payload
 * The speech checkpoints are billing rows, not latencies: they are logged with durationMs null (the window is in the
 * payload), so the rollup's latency figures only hold real call durations. A discarded preemptive LLM stream is not
 * timed either (its duration is when it was cancelled).
 * A checkpoint runs every CHECKPOINT_MS and once at session end. Speech is metered per minute rather than per
 * utterance because the counters already aggregate it, and a minute is fine-grained enough for any report.
 *
 * Totals: the meter subscribes to its conversation id (observeUsage), so it sees every call logged under it, its own
 * and askJev's alike, and adds it to a line per (step, model, unit). Each checkpoint costs what came in since the last
 * one at the usage queue's cached prices (costOf, the same price list and rule the rollup is costed with), then
 * flushes the queue and upserts the summary (saveVoiceConversation) with the cumulative figures: cost, breakdown and
 * lines, no per-call rows read back. A crash loses at most one interval of counters. Checkpoints are serialised, and
 * the last one (close) runs from the job's shutdown callback.
 *
 * Latency (src/lib/usage/latency.ts), as timing samples with no cost (logTiming → latency_daily), never as calls:
 *   request  ingest.voice_turn.save|clarify|correct, voice.answer   one per turn: end of the user's turn → first audio
 *            of the reply (the turn log's first_tts_audio; a turn whose reply was never heard is an untimed error)
 *            voice.capture_reply   a reply to a handed-off web capture: submit_text RPC received → first audio
 *   step     asr.final        end of speech → ASR final (QwenRealtimeSTT.onFinalLatency)
 *            tts.first_audio[.cached]  text handed over → first audio frame (TtsUsage.onFirstAudio)
 *            llm.first_token  LLM request → first chunk (QwenLLM's usage report)
 *            voice.jev_wait   end of turn → Jev's answer in hand; voice.db_save  the save turn's record write
 *            voice.agent_ready  joined the room → session started (agent/main.ts)
 *            voice.capture_first_audio  joined the room → first audio of the session's first capture reply
 * The turn latencies are also kept per conversation (count, sum, max, histogram) on the summary row.
 */
import type { TtsProvider } from "../config";
import type { TurnLog } from "../contracts";
import { uuidv5 } from "../db/uuid";
import type { LlmCallUsage } from "../llm/qwen-llm";
import type { ConversationLineJson, CostBreakdownJson } from "@/lib/db/schema";
import type { UsageContext } from "@/lib/usage/context";
import { bucketOf, saveVoiceConversation, zeroBreakdown, type Bucket } from "@/lib/usage/conversations";
import { addSample, emptyAcc, type LatencyAcc, type RequestKind, type StepName } from "@/lib/usage/latency";
import { costOf, flushUsage, logModelCall, logTiming, observeUsage, type ModelCall, type UsageEvent } from "@/lib/usage/queue";

export const CHECKPOINT_MS = 60_000;
/** How long the shutdown checkpoint may take before the job gives up on it. */
const CLOSE_TIMEOUT_MS = 10_000;

/** The usage request id of every call of the session, and the voice_conversations primary key. */
export const conversationId = (sessionId: string) => uuidv5(`conversation:${sessionId}`);

/** Cumulative counters the meter samples (QwenRealtimeSTT, and the phrase cache's TtsUsage). */
export type SttCounters = { readonly audioUsage: { receivedSec: number; sentSec: number } };
export type TtsCounters = { readonly total: { chars: number; cachedChars: number; prewarmChars: number; audioMs: number } };

export type MeterOptions = {
  sessionId: string;
  room: string | null;
  userId: string;
  tenantId: string;
  stt: (SttCounters & { readonly model: string }) | null;
  /** The session's TTS counters and model; null with the browser voice. */
  tts: (TtsCounters & { readonly model: string; readonly provider: string }) | null;
  ttsProvider: TtsProvider;
  /** Database writes, swappable in tests. */
  flush?: () => Promise<void>;
  save?: typeof saveVoiceConversation;
  log?: (call: ModelCall) => void;
  /** Timing samples (default: the usage queue's logTiming). */
  timing?: typeof logTiming;
  /** Subscribes to the calls logged under the conversation id (default: the usage queue's observeUsage). */
  observe?: typeof observeUsage;
  /** What a call costs (default: the usage queue's costOf, from its cached price list). */
  cost?: typeof costOf;
  now?: () => number;
};

/** A line's running totals, plus what has come in since it was last costed. */
type Line = ConversationLineJson & { bucket: Bucket; pending: { inputTokens: number; outputTokens: number; quantity: number } };

/** The billed figures of a conversation, from its lines. */
export type ConversationTotals = {
  asrSecondsSent: number;
  ttsChars: number;
  llmInputTokens: number;
  llmOutputTokens: number;
  jevInputTokens: number;
  costUsd: number;
  breakdown: CostBreakdownJson;
  lines: ConversationLineJson[];
};

type Sample = { sentSec: number; heardSec: number; ttsChars: number; ttsCached: number; ttsAudioMs: number; spoken: number };

export class ConversationMeter {
  readonly id: string;
  readonly context: UsageContext;
  readonly startedAt: Date;
  #turns = 0;
  /** Heard texts the echo and noise filter dropped (route "ignored" in the turn log). */
  #ignored = 0;
  /** Characters the agent said, counted by the session (used for the browser voice, which has no TTS counters). */
  #spoken = 0;
  #last: Sample = { sentSec: 0, heardSec: 0, ttsChars: 0, ttsCached: 0, ttsAudioMs: 0, spoken: 0 };
  #lastAt: number;
  #timer: ReturnType<typeof setInterval> | null = null;
  #chain: Promise<void> = Promise.resolve();
  #closed: Promise<void> | null = null;
  readonly #now: () => number;
  readonly #log: (call: ModelCall) => void;
  readonly #timing: typeof logTiming;
  /** Turn latency (end of turn → first audio) of this conversation. */
  readonly #turnLatency: LatencyAcc = emptyAcc();
  readonly #lines = new Map<string, Line>();
  readonly #unobserve: () => void;

  constructor(private readonly opts: MeterOptions) {
    this.#now = opts.now ?? Date.now;
    this.#log = opts.log ?? logModelCall;
    this.#timing = opts.timing ?? logTiming;
    this.id = conversationId(opts.sessionId);
    this.context = { requestId: this.id, userId: opts.userId, tenantId: opts.tenantId, flow: "ingest" };
    this.startedAt = new Date(this.#now());
    this.#lastAt = this.#now();
    this.#unobserve = (opts.observe ?? observeUsage)(this.id, (e) => this.#record(e));
  }

  /** One call logged under the conversation id: added to its (step, model, unit) line, costed at the next checkpoint. */
  #record(e: UsageEvent): void {
    const key = `${e.step}\u0000${e.model}\u0000${e.unit}`;
    let line = this.#lines.get(key);
    if (!line) {
      line = { step: e.step, model: e.model, unit: e.unit, calls: 0, inputTokens: 0, outputTokens: 0, quantity: 0, costUsd: 0, bucket: bucketOf(e), pending: { inputTokens: 0, outputTokens: 0, quantity: 0 } };
      this.#lines.set(key, line);
    }
    line.calls += 1;
    line.inputTokens += e.inputTokens;
    line.outputTokens += e.outputTokens;
    line.quantity += e.quantity;
    line.pending.inputTokens += e.inputTokens;
    line.pending.outputTokens += e.outputTokens;
    line.pending.quantity += e.quantity;
  }

  /** Costs every line's calls since the last time. A price lookup that fails leaves them for the next checkpoint. */
  async #costPending(): Promise<void> {
    const cost = this.opts.cost ?? costOf;
    for (const line of this.#lines.values()) {
      const p = line.pending;
      if (p.inputTokens === 0 && p.outputTokens === 0 && p.quantity === 0) continue;
      try {
        line.costUsd += await cost({ model: line.model, unit: line.unit, ...p });
        line.pending = { inputTokens: 0, outputTokens: 0, quantity: 0 };
      } catch (e) {
        console.warn(`[usage] conversation ${this.id}: could not price ${line.model}: ${(e as Error).message}`);
      }
    }
  }

  /** The conversation's billed figures so far (costed lines only; see #costPending). */
  totals(): ConversationTotals {
    const breakdown = zeroBreakdown();
    const out: ConversationTotals = { asrSecondsSent: 0, ttsChars: 0, llmInputTokens: 0, llmOutputTokens: 0, jevInputTokens: 0, costUsd: 0, breakdown, lines: [] };
    for (const l of this.#lines.values()) {
      breakdown[l.bucket] += l.costUsd;
      out.costUsd += l.costUsd;
      if (l.unit === "seconds") out.asrSecondsSent += l.quantity;
      if (l.unit === "chars") out.ttsChars += l.quantity;
      if (l.bucket === "llmBuild" || l.bucket === "llmIngest") {
        out.llmInputTokens += l.inputTokens;
        out.llmOutputTokens += l.outputTokens;
      }
      if (l.bucket === "jev") out.jevInputTokens += l.inputTokens;
      out.lines.push({ step: l.step, model: l.model, unit: l.unit, calls: l.calls, inputTokens: l.inputTokens, outputTokens: l.outputTokens, quantity: round4(l.quantity), costUsd: round8(l.costUsd) });
    }
    out.lines.sort((a, b) => b.costUsd - a.costUsd || a.step.localeCompare(b.step) || a.model.localeCompare(b.model));
    out.asrSecondsSent = round3(out.asrSecondsSent);
    out.ttsChars = Math.round(out.ttsChars);
    out.costUsd = round8(out.costUsd);
    for (const k of Object.keys(breakdown) as Bucket[]) breakdown[k] = round8(breakdown[k]);
    return out;
  }

  /** The conversation's usage context labelled with `step`, for code that logs through currentUsage() (askJev). */
  contextFor(step: string): UsageContext {
    return { ...this.context, step };
  }

  log(call: Omit<ModelCall, "context">): void {
    this.#log({ ...call, context: this.context });
  }

  /** One LLM request, reported by QwenLLM when its stream ends or is closed. */
  llm(u: LlmCallUsage): void {
    if (u.firstTokenMs != null) this.step("llm.first_token", u.firstTokenMs);
    this.log({
      model: u.model,
      provider: "dashscope",
      step: u.step,
      inputTokens: u.inputTokens,
      outputTokens: u.outputTokens,
      // A discarded preemptive stream's duration is when it was cancelled, not a latency.
      durationMs: u.step === "llm.preemptive" ? null : u.durationMs,
      ...(u.error === undefined ? {} : { error: u.error }),
      ...(u.estimated ? { payload: { estimated: true, note: "closed before the provider's usage chunk; input estimated from the chat context" } } : {}),
    });
  }

  turn(): void {
    this.#turns += 1;
  }

  /** How many heard texts the echo and noise filter dropped in this conversation. */
  get ignoredTurns(): number {
    return this.#ignored;
  }

  /** One stage timing of this conversation (no cost), into latency_daily. */
  step(name: StepName, ms: number | null): void {
    this.#timing({ scope: "step", name, durationMs: ms, context: this.context });
  }

  /** The request kind of a turn, by its route; a reply to a handed-off web capture is voice.capture_reply whatever its route. */
  static turnKind(route: Exclude<TurnLog["route"], "ignored">, captureReply = false): RequestKind {
    if (captureReply) return "voice.capture_reply";
    return route === "save" ? "ingest.voice_turn.save" : route === "clarify" ? "ingest.voice_turn.clarify" : route === "correct" ? "ingest.voice_turn.correct" : "voice.answer";
  }

  /**
   * A turn as the turn log wrote it: its latency (end of turn → first audio heard) as one request of its route's kind,
   * the Jev wait and the DB save as steps, and the turn latency into the conversation's own figures.
   */
  turnTimed(l: TurnLog): void {
    // A dropped echo or noise fragment is not a turn: nothing was billed after the ASR and no reply was due.
    if (l.route === "ignored") {
      this.#ignored += 1;
      return;
    }
    const heard = l.t.first_tts_audio;
    this.#timing({ scope: "request", name: ConversationMeter.turnKind(l.route, !!l.capture_id), durationMs: heard, error: heard === null, context: this.context });
    if (heard !== null) addSample(this.#turnLatency, heard);
    if (l.t.jev_done !== null) this.step("voice.jev_wait", l.t.jev_done);
    if (l.route === "save" && l.t.db_done !== null && l.t.jev_done !== null) this.step("voice.db_save", Math.max(0, l.t.db_done - l.t.jev_done));
    // The session's first capture reply: from the agent joining the room to the acknowledgement's first audio.
    if (l.capture_id && l.since_join_ms != null && heard !== null) this.step("voice.capture_first_audio", l.since_join_ms + heard);
  }

  /** The conversation's turn latency figures so far. */
  turnLatency(): { timedTurns: number; turnLatencyMsSum: number; turnLatencyMsMax: number; turnLatencyHist: number[] } {
    const a = this.#turnLatency;
    return { timedTurns: a.timed, turnLatencyMsSum: a.sumMs, turnLatencyMsMax: a.maxMs, turnLatencyHist: [...a.hist] };
  }

  /** A line the agent said (fixed line or LLM reply), for the browser voice's character count. */
  spoken(text: string | undefined | null): void {
    if (text) this.#spoken += text.length;
  }

  #sample(): Sample {
    const a = this.opts.stt?.audioUsage;
    const t = this.opts.tts?.total;
    return {
      sentSec: a?.sentSec ?? 0,
      heardSec: a?.receivedSec ?? 0,
      ttsChars: t ? t.chars + t.prewarmChars : 0,
      ttsCached: t?.cachedChars ?? 0,
      ttsAudioMs: t?.audioMs ?? 0,
      spoken: this.#spoken,
    };
  }

  /** Logs the speech used since the last call: one ASR row and one TTS row, each only when something changed. */
  meterSpeech(): void {
    const now = this.#now();
    const s = this.#sample();
    const d = {
      sent: s.sentSec - this.#last.sentSec,
      heard: s.heardSec - this.#last.heardSec,
      chars: s.ttsChars - this.#last.ttsChars,
      cached: s.ttsCached - this.#last.ttsCached,
      audioMs: s.ttsAudioMs - this.#last.ttsAudioMs,
      spoken: s.spoken - this.#last.spoken,
    };
    const windowMs = now - this.#lastAt;
    this.#last = s;
    this.#lastAt = now;
    const stt = this.opts.stt;
    if (stt && (d.sent > 0 || d.heard > 0)) {
      this.log({
        model: stt.model,
        provider: "dashscope",
        step: "asr",
        unit: "seconds",
        quantity: d.sent,
        durationMs: null,
        payload: { secondsSent: round3(d.sent), secondsHeard: round3(d.heard), windowMs },
      });
    }
    const tts = this.opts.tts;
    if (tts && (d.chars > 0 || d.cached > 0 || d.audioMs > 0)) {
      this.log({
        model: tts.model,
        provider: tts.provider,
        step: "tts",
        unit: "chars",
        quantity: d.chars,
        durationMs: null,
        payload: { provider: this.opts.ttsProvider, billedChars: d.chars, cachedChars: d.cached, audioMs: Math.round(d.audioMs), windowMs },
      });
    } else if (!tts && d.spoken > 0) {
      // The page speaks the transcript with the Web Speech API: nothing billed, the characters are kept for reference.
      this.log({ model: "browser-tts", provider: "browser", step: "tts", unit: "chars", quantity: 0, durationMs: null, payload: { provider: "browser", spokenChars: d.spoken, windowMs } });
    }
  }

  /** Meters speech, flushes the usage queue, upserts the summary. Serialised; never throws. */
  checkpoint(final = false): Promise<void> {
    const run = async () => {
      try {
        this.meterSpeech();
        await this.#costPending();
        await (this.opts.flush ?? flushUsage)();
        const now = this.#now();
        const s = this.#sample();
        await (this.opts.save ?? saveVoiceConversation)({
          ...this.totals(),
          ...this.turnLatency(),
          id: this.id,
          userId: this.opts.userId,
          tenantId: this.opts.tenantId,
          room: this.opts.room,
          startedAt: this.startedAt,
          endedAt: final ? new Date(now) : null,
          durationMs: now - this.startedAt.getTime(),
          turns: this.#turns,
          asrSecondsHeard: round3(s.heardSec),
          ttsCachedChars: s.ttsCached,
          ttsAudioMs: s.ttsAudioMs,
          ttsProvider: this.opts.ttsProvider,
        });
      } catch (e) {
        console.warn(`[usage] conversation ${this.id} checkpoint failed: ${(e as Error).message}`);
      }
    };
    this.#chain = this.#chain.then(run, run);
    return this.#chain;
  }

  /** Starts the periodic checkpoints. The timer never keeps the process alive. */
  start(intervalMs = CHECKPOINT_MS): void {
    if (this.#timer || this.#closed) return;
    this.#timer = setInterval(() => void this.checkpoint(false), intervalMs);
    this.#timer.unref?.();
  }

  /** The last checkpoint, from the job's shutdown callback: bounded, so a dead database cannot hold the job open. */
  close(): Promise<void> {
    if (this.#closed) return this.#closed;
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        console.warn(`[usage] conversation ${this.id}: final checkpoint still running after ${CLOSE_TIMEOUT_MS / 1000}s, giving up`);
        resolve();
      }, CLOSE_TIMEOUT_MS);
    });
    this.#closed = Promise.race([this.checkpoint(true), deadline]).finally(() => {
      clearTimeout(timer);
      this.#unobserve();
    });
    return this.#closed;
  }
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const round4 = (n: number) => Math.round(n * 1e4) / 1e4;
const round8 = (n: number) => Math.round(n * 1e8) / 1e8;
