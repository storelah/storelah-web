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
 * Why the explicit discard: when onUserTurnCompleted throws StopResponse the SDK returns before it looks at the
 * preemptive generation (AgentActivity.userTurnCompletedImpl, `if (stopped) return;`), so the speculative LLM request
 * keeps running unscheduled until the next turn replaces it. It is never played, but it costs tokens and may still be
 * streaming, so it is cancelled here.
 */
import { llm, voice } from "@livekit/agents";
import { ttsUsageOf } from "../speech/phrase-cache";
import type { SessionState } from "./state";
import { redirectLine } from "./focus";
import { processTurn, type Outcome } from "./process";
import { TurnStore } from "./turns";
import { failureCode } from "@/lib/ingest/capture-log";

type ActivityInternals = { cancelPreemptiveGeneration?: (source?: string) => void };

export class IngestAgent extends voice.Agent {
  readonly turns: TurnStore;

  constructor(
    private readonly state: SessionState,
    opts: { instructions: string; tools: voice.AgentOptions<unknown>["tools"] },
  ) {
    super({ instructions: opts.instructions, tools: opts.tools });
    this.turns = new TurnStore(state);
  }

  /** Wires the session events the hot path and the turn log listen to. Call once, after session.start. */
  attach(session: voice.AgentSession): void {
    // Per-turn TTS character counts (billed vs cached) for the turn log; null with the browser voice.
    this.state.turnLog.useTts(ttsUsageOf(session.tts));
    session.on(voice.AgentSessionEventTypes.UserInputTranscribed, (ev) => {
      if (ev.isFinal) this.turns.onFinal(ev.transcript);
    });
    session.on(voice.AgentSessionEventTypes.AgentStateChanged, (ev) => {
      if (ev.newState === "speaking") this.state.turnLog.firstAudio();
      else if (ev.newState === "listening") this.state.turnLog.listening();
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

  override async onUserTurnCompleted(chatCtx: llm.ChatContext, newMessage: llm.ChatMessage): Promise<void> {
    const t0 = Date.now();
    const text = (newMessage.textContent ?? "").trim();
    const { turnId, fired } = this.turns.take(text);
    if (!text) return;
    this.state.turnLog.start(turnId, "voice", this.state.schema.current().version, t0);
    this.state.meter?.turn();

    let outcome: Outcome;
    try {
      outcome = await this.state.exclusive(() => processTurn(this.state, { turnId, text, source: "voice", t0, fired }));
    } catch (e) {
      // Anything unexpected: the LLM answers as if this were chat (a focused session asks its question again). Never
      // leave the user in silence.
      console.warn(`[agent] turn ${turnId} failed${this.state.focus ? "" : ", handing to the LLM"}: ${failureCode(e)}`);
      if (!this.state.focus) return;
      outcome = { kind: "stop", say: redirectLine(this.state), route: "llm" };
    }

    if (outcome.kind === "stop") {
      this.discardPreemptive();
      this.speak(outcome.say);
      await this.remember(text, outcome.say);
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
    if (outcome.kind === "stop") {
      this.speak(outcome.say);
      await this.remember(text, outcome.say);
    } else {
      if (outcome.say) this.speak(outcome.say);
      try {
        this.session.generateReply({ userInput: text, ...(outcome.note ? { instructions: outcome.note } : {}) });
      } catch (e) {
        console.warn(`[agent] generateReply for typed turn ${turnId} failed: ${(e as Error).message}`);
      }
    }
    return { turnId, outcome };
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
