/**
 * Per-turn timing log: one JSON line per user turn in AGENT_TURN_LOG, plus a one-line console summary.
 *
 * Clock: `end_of_speech` (0) is when the framework hands the finished turn to onUserTurnCompleted (or when a typed
 * entry arrives). The SDK's EOU metrics are emitted only for turns that reach the LLM (never after StopResponse), so
 * the hook's entry is the one timestamp every route has; the endpointing delay before it is the same for all routes.
 * `first_tts_audio` is the first time, after the turn's route is decided, that the session's agent state turns "speaking", which the SDK sets when the first audio frame of a
 * speech is actually played out (AgentActivity.tryStartAgentSpeech on firstFrameFut), i.e. what the user hears.
 *
 * Each written line is also handed to `onWrite` (the voice meter: turn latency into the usage rollup and the
 * conversation's summary), so the dashboard has the same figures without reading this file.
 *
 * TTS characters: the line is written once the turn's replies have finished, not at first audio, so `tts_chars` covers
 * the whole reply (a save+answer turn speaks the confirmation, then the LLM's answer). "Finished" is the agent going
 * back to listening for SETTLE_MS, the next turn starting, the session ending, or MAX_REPLY_MS after the first audio.
 * The counts come from the phrase cache's `TtsUsage.take()` (agent/speech/phrase-cache.ts), which is read and reset
 * when the line is written; lines spoken between turns (the greeting) land in the next turn written.
 */
import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import type { Route, RouterCall, TurnLog, TurnSource } from "../contracts";
import type { TtsUsage } from "../speech/phrase-cache";

/** A turn whose first audio has not been heard yet is flushed without it after this long. */
const AUDIO_WAIT_MS = 20_000;
/** After the agent stops speaking, wait this long for more of the same reply (an LLM answer after a confirmation). */
const SETTLE_MS = 2_500;
/** A reply still playing this long after its first audio is written anyway. */
const MAX_REPLY_MS = 60_000;

export class TurnLogger {
  /** `armed` once the turn's route is known: speech that starts before that belongs to the previous reply. */
  #open: { log: TurnLog; t0: number; timer: NodeJS.Timeout; settle: NodeJS.Timeout | null; armed: boolean } | null = null;
  #dirReady: Promise<unknown> | null = null;
  #tts: Pick<TtsUsage, "take"> | null = null;
  /** Called with every line as it is written (never throws into the logger). */
  onWrite: ((log: TurnLog) => void) | null = null;

  constructor(
    private readonly path: string,
    private readonly sessionId: string,
  ) {}

  /** Starts the clock for a turn; flushes the previous one if it never got audio. */
  start(turnId: string, source: TurnSource, schemaVersion: string, t0 = Date.now()): void {
    if (this.#open) this.flush();
    const log: TurnLog = {
      turn_id: turnId,
      session_id: this.sessionId,
      source,
      route: "llm",
      route_detail: "",
      intent: null,
      intent_p: null,
      table: null,
      table_probabilities: {},
      jev_error: null,
      t: { end_of_speech: 0, jev_done: null, db_done: null, first_tts_audio: null },
      jev_ms: null,
      tts_chars: null,
      tts_cached_chars: null,
      schema_version: schemaVersion,
      at: new Date(t0).toISOString(),
    };
    this.#open = { log, t0, timer: setTimeout(() => this.flush(), AUDIO_WAIT_MS), settle: null, armed: false };
    this.#open.timer.unref?.();
  }

  /** The session's TTS character counters (null: no server TTS, the fields stay null). */
  useTts(usage: Pick<TtsUsage, "take"> | null): void {
    this.#tts = usage;
  }

  get t0(): number | null {
    return this.#open?.t0 ?? null;
  }

  jev(call: RouterCall): void {
    const o = this.#open;
    if (!o || o.log.turn_id !== call.turnId) return;
    o.log.t.jev_done = Date.now() - o.t0;
    o.log.jev_ms = call.ms;
    o.log.jev_error = call.error;
    const intent = call.answers?.intent;
    o.log.intent = intent?.choice ?? null;
    o.log.intent_p = intent ? (intent.probabilities[intent.choice] ?? intent.confidence) : null;
    o.log.table_probabilities = call.answers?.table?.probabilities ?? {};
  }

  route(turnId: string, route: Route): void {
    const o = this.#open;
    if (!o || o.log.turn_id !== turnId) return;
    o.armed = true;
    o.log.route = route.kind;
    o.log.route_detail =
      route.kind === "save" ? (route.alsoAnswer ? "save+answer" : "save") : route.kind === "clarify" ? route.reason : route.kind === "correct" ? route.action : route.reason;
    o.log.table = route.kind === "save" ? route.record.table.label : route.kind === "clarify" ? route.pending.tableKey : (route.kind === "correct" ? route.tableKey : null) ?? null;
  }

  /**
   * The turn replies to a web capture handed off to the agent: its intent was decided on the web, and the first audio
   * (the acknowledgement, spoken before any route) counts, so the turn is armed at once.
   */
  captureReply(turnId: string, captureId: string, intent: string | null, sinceJoinMs: number | null = null): void {
    const o = this.#open;
    if (!o || o.log.turn_id !== turnId) return;
    o.armed = true;
    o.log.capture_id = captureId;
    if (sinceJoinMs !== null) o.log.since_join_ms = sinceJoinMs;
    o.log.intent = intent;
    o.log.intent_p = intent ? 1 : null;
    o.log.route_detail = `capture:${intent ?? "unknown"}`;
  }

  /**
   * Something heard that the echo and noise filter dropped (agent/session/turn-filter.ts): written at once as its own
   * line, route "ignored" with the reason as the detail, so dropped turns are counted next to real ones. No Jev, no
   * reply, so every timing is null. An open turn is left as it is.
   */
  ignored(turnId: string, source: TurnSource, schemaVersion: string, reason: string, words: number): void {
    const l: TurnLog = {
      turn_id: turnId,
      session_id: this.sessionId,
      source,
      route: "ignored",
      route_detail: reason,
      intent: null,
      intent_p: null,
      table: null,
      table_probabilities: {},
      jev_error: null,
      t: { end_of_speech: 0, jev_done: null, db_done: null, first_tts_audio: null },
      jev_ms: null,
      tts_chars: null,
      tts_cached_chars: null,
      schema_version: schemaVersion,
      at: new Date().toISOString(),
    };
    console.log(`[turn] ${turnId} ${source} route=ignored/${reason} words=${words}`);
    this.#write(l);
  }

  /** Overrides the route detail (e.g. a save that failed in the DB and fell back to clarifying). */
  detail(turnId: string, detail: string): void {
    if (this.#open?.log.turn_id === turnId) this.#open.log.route_detail = detail;
  }

  db(turnId: string): void {
    const o = this.#open;
    if (o && o.log.turn_id === turnId) o.log.t.db_done = Date.now() - o.t0;
  }

  /** Agent state became "speaking": the first time, it is the first audio of the reply to the open turn. */
  firstAudio(): void {
    const o = this.#open;
    if (!o || !o.armed) return;
    if (o.settle) clearTimeout(o.settle);
    o.settle = null;
    if (o.log.t.first_tts_audio !== null) return;
    o.log.t.first_tts_audio = Date.now() - o.t0;
    clearTimeout(o.timer);
    o.timer = setTimeout(() => this.flush(), MAX_REPLY_MS);
    o.timer.unref?.();
  }

  /** Agent state became "listening": once the reply has been heard, the turn is written unless more speech follows. */
  listening(): void {
    const o = this.#open;
    if (!o || o.log.t.first_tts_audio === null || o.settle) return;
    o.settle = setTimeout(() => this.flush(), SETTLE_MS);
    o.settle.unref?.();
  }

  flush(): void {
    const o = this.#open;
    if (!o) return;
    this.#open = null;
    clearTimeout(o.timer);
    if (o.settle) clearTimeout(o.settle);
    const l = o.log;
    const chars = this.#tts?.take();
    if (chars) {
      l.tts_chars = chars.chars;
      l.tts_cached_chars = chars.cachedChars;
    }
    console.log(
      `[turn] ${l.turn_id} ${l.source} route=${l.route}/${l.route_detail} intent=${l.intent ?? "-"}${l.intent_p != null ? `@${l.intent_p.toFixed(2)}` : ""} table=${l.table ?? "-"} jev=${l.jev_ms ?? "-"}ms${l.jev_error ? `(${l.jev_error})` : ""} db=${l.t.db_done ?? "-"} audio=${l.t.first_tts_audio ?? "-"}ms tts=${l.tts_chars ?? "-"}+${l.tts_cached_chars ?? "-"}cached chars`,
    );
    this.#write(l);
  }

  #write(l: TurnLog): void {
    try {
      this.onWrite?.(l);
    } catch (e) {
      console.warn(`[agent] turn log listener failed: ${(e as Error).message}`);
    }
    this.#dirReady ??= mkdir(dirname(this.path), { recursive: true });
    this.#dirReady
      .then(() => appendFile(this.path, `${JSON.stringify(l)}\n`))
      .catch((e: Error) => console.warn(`[agent] turn log write failed: ${e.message}`));
  }
}
