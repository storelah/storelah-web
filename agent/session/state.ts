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
import type { ActivityTracker } from "@/lib/audio/activity";
import { localDate, localIso } from "./clock";

export type LastRecord = NonNullable<TurnState["last"]> & {
  /** The turn the record was saved in: every later event about it carries this turn_id. */
  turnId: string;
};

export class SessionState {
  history: HistoryLine[] = [];
  pending: PendingRecord | null = null;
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
  /** What the agent is doing, published on `agent.activity` (agent/livekit/activity.ts); null in tests and scripts. */
  activity: ActivityTracker | null = null;
  /** When the agent joined the room (Date.now()); null in tests and scripts. */
  joinedAt: number | null = null;
  /** Capture replies started in this session (the first is timed from joinedAt: voice.capture_first_audio). */
  captureReplies = 0;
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
