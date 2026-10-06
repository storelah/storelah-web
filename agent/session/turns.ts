/**
 * The turn store: starts the router call while the user is still finishing the turn.
 *
 * Every final STT segment extends the current turn's text and fires ONE router (Jev) call with the text so far; a newer
 * final aborts the older call and replaces it. When the framework then ends the turn (onUserTurnCompleted, after the
 * endpointing delay), the call fired with the same text is usually already done or nearly so, which is where the
 * latency win comes from. `take` hands that call over and starts the next turn.
 */
import type { ParsedValues, RouterCall, TurnSource, TurnState } from "../contracts";
import { parseValues } from "../extract/parse";
import { callRouter } from "../router/call";
import { withUsageContext } from "@/lib/usage/context";
import type { SessionState } from "./state";

export type FiredCall = {
  turnId: string;
  text: string;
  norm: string;
  turn: TurnState;
  /** What the deterministic parsers found; kept so a timed-out call can still be routed on it. */
  parsed: ParsedValues;
  promise: Promise<RouterCall>;
  controller: AbortController;
  firedAt: number;
};

/** Case, punctuation and spacing do not change what Jev is asked about. */
export const normaliseText = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}.]+/gu, " ")
    .replace(/\.(?!\d)/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * The call's own timeout is generous on purpose: a call fired on an early final has the rest of the user's speech plus
 * the endpointing delay to finish. The hard budget (AGENT_JEV_TIMEOUT_MS) is applied where the answer is awaited.
 */
const callTimeoutMs = (state: SessionState) => Math.max(state.cfg.jevTimeoutMs * 4, 3000);

/** Fires one router call for `text`. Synchronous up to the network call (parsing is local and fast). */
export function fireRouter(state: SessionState, turnId: string, text: string, source: TurnSource): FiredCall {
  const turn = state.turnState(turnId, text, source);
  const controller = new AbortController();
  const schema = state.schema.current();
  let promise: Promise<RouterCall>;
  let parsed: ParsedValues = { candidates: [], looksLikeIngest: false };
  try {
    parsed = parseValues(text, { today: turn.today, now: turn.now, timeZone: state.cfg.timeZone });
    const started = Date.now();
    const call = () => callRouter(schema, turn, parsed, { model: state.cfg.jevModel, timeoutMs: callTimeoutMs(state), signal: controller.signal });
    // askJev logs its call from currentUsage(): run it inside the conversation's context so it is billed to it.
    const meter = state.meter;
    promise = (meter ? withUsageContext(meter.contextFor("decide"), call) : call()).catch(
      (e: Error): RouterCall => ({ turnId, transcript: text, parsed, answers: null, error: "error", errorMessage: e.message, model: null, ms: Date.now() - started }),
    );
  } catch (e) {
    // A parser bug must not take the turn down: the call resolves as failed and routing falls back.
    const err = e as Error;
    promise = Promise.resolve({ turnId, transcript: text, parsed, answers: null, error: "error", errorMessage: err.message, model: null, ms: 0 });
  }
  return { turnId, text, norm: normaliseText(text), turn, parsed, promise, controller, firedAt: Date.now() };
}

export class TurnStore {
  #turnId: string;
  #finals: string[] = [];
  #inflight: FiredCall | null = null;

  /**
   * `shouldFire`: whether the turn's text so far is worth a router call. The echo and noise filter says no to filler,
   * echo and noise (agent/session/turn-filter.ts), so a dropped turn never costs a Jev call.
   */
  constructor(
    private readonly state: SessionState,
    private readonly shouldFire: (text: string) => boolean = () => true,
  ) {
    this.#turnId = state.nextTurnId("voice");
  }

  get turnId(): string {
    return this.#turnId;
  }

  /** A final STT segment of the current turn: extend the text and re-fire. */
  onFinal(segment: string): void {
    const s = segment.trim();
    if (!s) return;
    this.#finals.push(s);
    this.#inflight?.controller.abort();
    this.#inflight = null;
    const text = this.#finals.join(" ");
    if (this.shouldFire(text)) this.#inflight = fireRouter(this.state, this.#turnId, text, "voice");
  }

  /**
   * The turn ended with `text`. Returns the call fired for exactly that text (normalised) when there is one, else
   * aborts the stale call and returns null so the caller fires a fresh one. Either way the next turn starts now:
   * finals that arrive from here on belong to it.
   */
  take(text: string): { turnId: string; fired: FiredCall | null } {
    const turnId = this.#turnId;
    const inflight = this.#inflight;
    this.#inflight = null;
    this.#finals = [];
    this.#turnId = this.state.nextTurnId("voice");
    if (inflight && inflight.norm === normaliseText(text)) return { turnId, fired: inflight };
    inflight?.controller.abort();
    return { turnId, fired: null };
  }
}
