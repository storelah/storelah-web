/**
 * IngestAgent: a voice.Agent whose user turns go through the deterministic ingest path first and reach the LLM only
 * when the turn is a question or chat.
 *
 * Hot path (see docs/plans/voice-ingest-agent.md, "Turn flow"):
 *  1. `user_input_transcribed` finals → TurnStore.onFinal: accumulate the turn's text and fire the router call at once.
 *  2. onUserTurnCompleted → take the call fired for this exact text (or fire anew) → processTurn (bounded).
 *  3. save / clarify / correct → discard the SDK's preemptive LLM generation, say the outcome, record the exchange in
 *     the LLM's chat context, throw StopResponse (no LLM reply).
 *     save+answer / clarify+answer → say it, add a system note to this reply's context, return (the LLM answers).
 *     llm → return untouched, so the preemptive generation started on the same transcript is reused.
 *
 * Echo and noise (agent/session/turn-filter.ts): what the ASR hears is screened before any of the above. A final that
 * is the agent's own echo, filler or noise is dropped in the STT (`screenHeard`, wired as the STT's transcriptFilter),
 * so it neither interrupts the agent nor starts a turn; a turn whose joined text is still filler or noise fires no
 * router call (TurnStore's `shouldFire`), gets no LLM generation (`llmNode` returns nothing for it, preemptive included)
 * and is ended in onUserTurnCompleted with StopResponse and nothing said. Each drop is a turn-log line, route "ignored".
 *
 * Push-to-talk (capture-reply channels, agent/session/push-to-talk.ts): turns are committed when the user releases the
 * mic, not by VAD; an empty committed turn is stopped the same way, and speech heard during a hold is never "echo".
 *
 * Why the explicit discard: when onUserTurnCompleted throws StopResponse the SDK returns before it looks at the
 * preemptive generation (AgentActivity.userTurnCompletedImpl, `if (stopped) return;`), so the speculative LLM request
 * keeps running unscheduled until the next turn replaces it. It is never played, but it costs tokens and may still be
 * streaming, so it is cancelled here.
 */
import { llm, voice } from "@livekit/agents";
import { pgHandoffStore } from "../db/handoff";
import { during } from "../livekit/activity";
import { ttsUsageOf } from "../speech/phrase-cache";
import { replyToCapture, type CaptureReply, type HandoffStore, type ReplyResult } from "./handoff";
import type { SessionState } from "./state";
import { processTurn, type Outcome } from "./process";
import { classifyHeard, EchoGuard, vocabularyOf, type Overlap, type Verdict } from "./turn-filter";
import type { PushToTalk } from "./push-to-talk";
import { normaliseText, TurnStore } from "./turns";
import { parseValues } from "../extract/parse";
import { localDate, localIso } from "./clock";

type ActivityInternals = { cancelPreemptiveGeneration?: (source?: string) => void };

/** How many dropped turn texts are remembered for llmNode (a preemptive generation may start on any of them). */
const SUPPRESSED_KEEP = 8;

export class IngestAgent extends voice.Agent {
  readonly turns: TurnStore;
  /** Timing of the agent's and the user's speech, for the echo rule. */
  readonly echo: EchoGuard;

  constructor(
    private readonly state: SessionState,
    opts: { instructions: string; tools: voice.AgentOptions<unknown>["tools"]; handoffStore?: HandoffStore },
  ) {
    super({ instructions: opts.instructions, tools: opts.tools });
    const f = state.cfg.turnFilter;
    this.echo = new EchoGuard({ windowMs: f.windowMs, minOverlap: f.minOverlap });
    this.turns = new TurnStore(state, (text) => {
      const v = this.classify(text, this.echo.turnOverlap());
      if (v.drop) this.#suppress(text);
      return !v.drop;
    });
    this.#handoffStore = opts.handoffStore ?? pgHandoffStore;
  }

  readonly #handoffStore: HandoffStore;
  /** Push-to-talk control in a capture-reply channel (agent/session/push-to-talk.ts); null with VAD turns. */
  pushToTalk: PushToTalk | null = null;

  /** Wires the session events the hot path and the turn log listen to. Call once, after session.start. */
  attach(session: voice.AgentSession): void {
    // Per-turn TTS character counts (billed vs cached) for the turn log; null with the browser voice.
    this.state.turnLog.useTts(ttsUsageOf(session.tts));
    session.on(voice.AgentSessionEventTypes.UserInputTranscribed, (ev) => {
      if (ev.isFinal) this.turns.onFinal(ev.transcript);
    });
    session.on(voice.AgentSessionEventTypes.UserStateChanged, (ev) => {
      if (ev.newState === "speaking") this.echo.userSpeaking();
    });
    session.on(voice.AgentSessionEventTypes.AgentStateChanged, (ev) => {
      this.echo.agentSpeaking(ev.newState === "speaking");
      if (ev.newState === "speaking") this.state.turnLog.firstAudio();
      else if (ev.newState === "listening") this.state.turnLog.listening();
      // The activity ring: the session's own state is Thinking (from the end of a turn to the first audio, tool calls
      // included) and Replying (speaking; with the browser voice only while the text is sent, the page adds its speech).
      this.state.activity?.set("thinking", ev.newState === "thinking");
      this.state.activity?.set("replying", ev.newState === "speaking");
    });
    session.on(voice.AgentSessionEventTypes.ConversationItemAdded, (ev) => {
      // LLM replies feed the router's short history; our own lines are pushed by processTurn.
      const item = ev.item;
      if (item.type === "message" && item.role === "assistant" && !this.#ownLines.has(item.id)) {
        this.state.pushHistory("agent", item.textContent ?? "");
        // An LLM reply; fixed lines are counted in speak().
        this.state.meter?.spoken(item.textContent);
      }
    });
  }

  #ownLines = new Set<string>();
  /** Normalised texts of turns the filter dropped, newest last (see llmNode). */
  #suppressed: string[] = [];

  /** The filter's verdict on `text` heard with `overlap`, from the session's current state. Off: everything passes. */
  classify(text: string, overlap: Overlap): Verdict {
    if (!this.state.cfg.turnFilter.enabled) return { drop: false, text };
    const tz = this.state.cfg.timeZone;
    let parsedCount = 0;
    try {
      parsedCount = parseValues(text, { today: localDate(tz), now: localIso(tz), timeZone: tz }).candidates.length;
    } catch {}
    return classifyHeard(text, {
      vocabulary: vocabularyOf(this.state.schema.current()),
      pending: this.state.pending !== null,
      parsedCount,
      overlap,
      agentText: this.echo.agentText,
      minOverlap: this.echo.cfg.minOverlap,
    });
  }

  /**
   * The STT's transcriptFilter: each transcript, before the framework sees it. A dropped final is logged as an ignored
   * turn; a dropped interim is just not shown (its final is judged on its own).
   */
  screenHeard(text: string, final: boolean): string | null {
    const v = this.classify(text, this.echo.overlapAt());
    if (!v.drop) return v.text;
    if (final) this.#ignored(v.reason, text);
    return null;
  }

  /** The leaked vocabulary hint was all the ASR returned (QwenRealtimeSTT.onVocabularyEcho with nothing kept). */
  vocabularyEcho(heard: string, kept: string): void {
    if (!kept) this.#ignored("vocabulary", heard);
  }

  #ignored(reason: string, text: string): void {
    const words = text.split(/\s+/).filter(Boolean).length;
    this.state.turnLog.ignored(this.state.nextTurnId("voice"), "voice", this.state.schema.current().version, reason, words);
  }

  #suppress(text: string): void {
    const n = normaliseText(text);
    if (this.#suppressed.includes(n)) return;
    this.#suppressed.push(n);
    if (this.#suppressed.length > SUPPRESSED_KEEP) this.#suppressed.shift();
  }

  /**
   * No LLM call for a turn the filter dropped. The SDK starts a preemptive generation on the transcript before the turn
   * is confirmed, and onUserTurnCompleted cannot stop that request from being sent; returning null here can (the
   * generation then ends with no text, generation.ts `llmStream === null`).
   */
  override async llmNode(chatCtx: llm.ChatContext, toolCtx: llm.ToolContext, modelSettings: voice.ModelSettings) {
    const last = chatCtx.items[chatCtx.items.length - 1];
    if (last?.type === "message" && last.role === "user" && this.#suppressed.includes(normaliseText(last.textContent ?? ""))) return null;
    return super.llmNode(chatCtx, toolCtx, modelSettings);
  }

  /** The agent's speech text as it is sent (fixed lines and LLM replies alike), kept for the echo rule. */
  override async transcriptionNode(text: Parameters<voice.Agent["transcriptionNode"]>[0], modelSettings: voice.ModelSettings) {
    const append = this.echo.agentLine();
    const tapped = (async function* () {
      for await (const chunk of text) {
        append(typeof chunk === "string" ? chunk : chunk.text);
        yield chunk;
      }
    })();
    return super.transcriptionNode(tapped, modelSettings);
  }

  override async onUserTurnCompleted(chatCtx: llm.ChatContext, newMessage: llm.ChatMessage): Promise<void> {
    const t0 = Date.now();
    const text = (newMessage.textContent ?? "").trim();
    this.pushToTalk?.committed();
    const overlap = this.echo.turnOverlap();
    this.echo.turnTaken();
    const { turnId, fired } = this.turns.take(text);
    // Nothing heard (a push-to-talk hold with no speech, or one whose every final the filter dropped): the SDK commits
    // a manual turn even with an empty transcript, so it is stopped here: no LLM reply, nothing said.
    if (!text) {
      fired?.controller.abort();
      this.discardPreemptive();
      this.#ignored("empty", text);
      throw new voice.StopResponse();
    }
    // Echo, filler or noise: no router call, no LLM, nothing said, nothing written (the pre-fired call, if any, is cancelled).
    const verdict = this.classify(text, overlap);
    if (verdict.drop) {
      fired?.controller.abort();
      this.#suppress(text);
      this.discardPreemptive();
      this.#ignored(verdict.reason, text);
      throw new voice.StopResponse();
    }
    this.state.turnLog.start(turnId, "voice", this.state.schema.current().version, t0);
    this.state.meter?.turn();

    let outcome: Outcome;
    try {
      outcome = await this.state.exclusive(() => processTurn(this.state, { turnId, text, source: "voice", t0, fired }));
    } catch (e) {
      // Anything unexpected: the LLM answers as if this were chat. Never leave the user in silence.
      console.warn(`[agent] turn ${turnId} failed, handing to the LLM: ${(e as Error).message}`);
      return;
    }

    if (outcome.kind === "stop") {
      this.discardPreemptive();
      if (outcome.say) {
        this.speak(outcome.say);
        await this.remember(text, outcome.say);
      } else this.#suppress(text);
      throw new voice.StopResponse();
    }
    if (outcome.say) this.speak(outcome.say);
    if (outcome.note) chatCtx.addMessage({ role: "system", content: outcome.note });
  }

  /**
   * A typed entry (ingest.submit_text RPC): the same processTurn as speech, source "text". The outcome is spoken like a
   * voice turn; an LLM turn is started with generateReply, whose `instructions` are appended to the agent's own.
   */
  async submitText(text: string): Promise<{ turnId: string; outcome: Outcome }> {
    const turnId = this.state.nextTurnId("text");
    const t0 = Date.now();
    this.state.turnLog.start(turnId, "text", this.state.schema.current().version, t0);
    this.state.meter?.turn();
    const outcome = await this.state.exclusive(() => processTurn(this.state, { turnId, text, source: "text", t0 }));
    this.#deliver(turnId, text, outcome);
    return { turnId, outcome };
  }

  /**
   * A web capture handed off to the agent (ingest.submit_text with capture_id; agent/session/handoff.ts): checked to be
   * this user's, acknowledged at once, then answered by the LLM or run as a correction. The turn is timed from `t0`, the
   * RPC's arrival, to the first audio (voice.capture_reply).
   */
  async replyToCapture(text: string, reply: CaptureReply, t0 = Date.now()): Promise<ReplyResult> {
    const state = this.state;
    const turnId = state.nextTurnId("text");
    const store = this.#handoffStore;
    return replyToCapture(
      {
        store: {
          capture: (tenantId, captureId) => store.capture(tenantId, captureId),
          // A correction's target is read first: Reading on the activity ring.
          lastSaved: (tenantId, userId) => during(state.activity, "reading", () => store.lastSaved(tenantId, userId), "your last entry"),
        },
        tenantId: state.tenantId,
        userId: state.userId,
        schema: () => state.schema.current(),
        started: (r) => {
          state.turnLog.start(turnId, "text", state.schema.current().version, t0);
          // The session's first capture reply is also timed from the agent joining the room (voice.capture_first_audio).
          const sinceJoin = state.captureReplies === 0 && state.joinedAt !== null ? Math.max(0, t0 - state.joinedAt) : null;
          state.captureReplies += 1;
          state.turnLog.captureReply(turnId, r.captureId, r.intent, sinceJoin);
          state.meter?.turn();
        },
        // The acknowledgement stays out of the router's history: it says nothing about the entry.
        speak: (line) => this.speak(line),
        correct: async (said, last) => {
          const outcome = await state.exclusive(() => {
            // The correction's target: the user's newest saved entry, wherever it was saved (web or this session).
            if (last) state.last = last;
            return processTurn(state, { turnId, text: said, source: "text", t0, forceIntent: "correction" });
          });
          this.#deliver(turnId, said, outcome);
        },
        answer: (said, note) => {
          state.pushHistory("user", said);
          this.#reply(turnId, said, note);
        },
        plain: async (said) => {
          const outcome = await state.exclusive(() => processTurn(state, { turnId, text: said, source: "text", t0 }));
          this.#deliver(turnId, said, outcome);
        },
      },
      reply,
      text,
    );
  }

  /** Speaks a typed turn's outcome, or asks the LLM (with the outcome's note) when the turn needs an answer. */
  #deliver(turnId: string, text: string, outcome: Outcome): void {
    if (outcome.kind === "stop") {
      if (!outcome.say) return;
      this.speak(outcome.say);
      void this.remember(text, outcome.say);
    } else {
      if (outcome.say) this.speak(outcome.say);
      this.#reply(turnId, text, outcome.note);
    }
  }

  #reply(turnId: string, text: string, note: string | null): void {
    try {
      this.session.generateReply({ userInput: text, ...(note ? { instructions: note } : {}) });
    } catch (e) {
      console.warn(`[agent] generateReply for typed turn ${turnId} failed: ${(e as Error).message}`);
    }
  }

  /** Speaks a fixed line without letting the SDK add it to the chat context (remember() does that, in order). */
  speak(text: string): void {
    this.state.meter?.spoken(text);
    try {
      this.session.say(text, { allowInterruptions: true, addToChatCtx: false });
    } catch (e) {
      console.warn(`[agent] say failed: ${(e as Error).message}`);
    }
  }

  /**
   * A StopResponse turn never reaches the chat context (the SDK only adds the user message when it generates a reply),
   * so the LLM would not know about "forty for lunch" when asked "how much did I spend today?". Both lines are added
   * here. Done after say(), so it costs nothing before the first audio.
   */
  async remember(userText: string, agentText: string): Promise<void> {
    try {
      const ctx = this.chatCtx.copy();
      ctx.addMessage({ role: "user", content: userText });
      const msg = ctx.addMessage({ role: "assistant", content: agentText });
      this.#ownLines.add(msg.id);
      await this.updateChatCtx(ctx);
    } catch (e) {
      console.warn(`[agent] chat context update failed: ${(e as Error).message}`);
    }
  }

  /** Cancels the speculative LLM generation the SDK started on this turn's transcript (see the file comment). */
  discardPreemptive(): void {
    try {
      const activity = (this as unknown as { _agentActivity?: ActivityInternals })._agentActivity;
      activity?.cancelPreemptiveGeneration?.call(activity, "user_turn");
    } catch (e) {
      console.warn(`[agent] could not cancel the preemptive generation: ${(e as Error).message}`);
    }
  }
}
