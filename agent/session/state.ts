/**
 * Everything one voice session remembers between turns: who it is for, the schema cache, the last few lines of
 * conversation (context for Jev), the entry waiting on a clarification, the record a correction would target, and the
 * turn logger. One instance per job; all mutation happens inside `exclusive`, so a typed entry arriving over RPC while a
 * spoken turn is being processed cannot interleave with it.
 */
import type { Room } from "@livekit/rtc-node";
import type { AgentConfig } from "../config";
import type { HistoryLine, PendingRecord, RouterCall, TurnSource, TurnState } from "../contracts";
import type { SchemaCache } from "../db/schema";
import { TurnLogger } from "../observability/turn-log";
import type { ConversationMeter } from "../usage/meter";
import { localDate, localIso } from "./clock";

export type LastRecord = NonNullable<TurnState["last"]> & {
  /** The turn the record was saved in: every later event about it carries this turn_id. */
  turnId: string;
};

export class SessionState {
  history: HistoryLine[] = [];
  pending: PendingRecord | null = null;
  /**
   * The held web capture this session was opened to settle (the record button's drawer), or null. While set, the
   * session answers nothing but that entry: questions and chat get the open question again (processTurn).
   */
  focus: string | null = null;
  last: LastRecord | null = null;
  /** The last undo, so "bring it back" / a redo can restore it from the trash. */
  lastUndo: { recordId: string; batchId: string; turnId: string } | null = null;
  /** record id -> the turn that created it, so RPC-driven events keep the entry's original turn_id. */
  readonly recordTurns = new Map<string, string>();
  /** The router call of recent turns, so a held entry confirmed by tap can be built for the table the user picked. */
  readonly calls = new Map<string, RouterCall>();
  readonly turnLog: TurnLogger;
  /** The conversation's consumption meter (agent/usage/meter.ts); null in tests and scripts, which log nothing. */
  meter: ConversationMeter | null = null;
  /** Called when the person speaks or taps (an RPC): restarts the session's idle clock (agent/session/limits.ts). */
  onActivity: () => void = () => {};
  #seq = 0;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(
    readonly cfg: AgentConfig,
    readonly tenantId: string,
    readonly userId: string,
    readonly sessionId: string,
    readonly room: Room,
    readonly schema: SchemaCache,
  ) {
    this.turnLog = new TurnLogger(cfg.turnLogPath, sessionId);
  }

  /** Short, unique within the session: "v3" for a spoken turn, "t4" for a typed one. */
  nextTurnId(source: TurnSource): string {
    this.#seq += 1;
    return `${source === "voice" ? "v" : "t"}${this.#seq}`;
  }

  pushHistory(role: HistoryLine["role"], text: string): void {
    const clean = text.trim();
    if (!clean) return;
    this.history.push({ role, text: clean.slice(0, 400) });
    const max = Math.max(2, this.cfg.historyTurns * 2);
    if (this.history.length > max) this.history.splice(0, this.history.length - max);
  }

  /** The router's view of this turn. `history` is the conversation BEFORE it (oldest first). */
  turnState(turnId: string, transcript: string, source: TurnSource): TurnState {
    const tz = this.cfg.timeZone;
    const now = new Date();
    return {
      turnId,
      transcript,
      source,
      history: [...this.history],
      pending: this.pending,
      focused: this.focus !== null,
      last: this.last ? { recordId: this.last.recordId, tableKey: this.last.tableKey, data: this.last.data } : null,
      today: localDate(tz, now),
      now: localIso(tz, now),
    };
  }

  rememberRecord(recordId: string, turnId: string): void {
    this.recordTurns.set(recordId, turnId);
    if (this.recordTurns.size > 500) this.recordTurns.delete(this.recordTurns.keys().next().value!);
  }

  rememberCall(call: RouterCall): void {
    this.calls.set(call.turnId, call);
    if (this.calls.size > 20) this.calls.delete(this.calls.keys().next().value!);
  }

  /** Runs `fn` after every earlier exclusive call has settled (success or failure). */
  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(fn, fn);
    this.#queue = run.catch(() => undefined);
    return run;
  }
}
