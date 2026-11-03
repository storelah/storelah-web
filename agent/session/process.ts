/**
 * processTurn: one user turn, spoken or typed, from transcript to outcome.
 *
 *   router call (pre-fired on STT finals, or fired now) ─▶ await ≤ remaining AGENT_JEV_TIMEOUT_MS budget
 *     ─▶ decideRoute (pure) ─▶ save → writeRecord │ clarify → keep pending │ correct → undo/update/move │ llm
 *     ─▶ event on ingest.events (fire-and-forget)  ─▶ Outcome: what to say, and whether the LLM should answer too
 *
 * The caller speaks the outcome: the voice hook says it and throws StopResponse, the submit_text RPC says it or asks the
 * LLM. Every await here is bounded and every failure becomes a spoken fallback or an LLM turn; nothing can hang a turn.
 */
import type { Route, RouterCall, TableCtx, TurnSource } from "../contracts";
import { limitErrorMessage } from "@/lib/record-limits";
import { AlreadySettledError, NothingToSaveError, discardClarification, moveRecord, recordClarification, undoRecord, updateRecord, writeRecord } from "../db/write";
import { ingestEvent, publishIngestEvent } from "../livekit/events";
import { ANSWERS_PENDING_MIN, decideRoute } from "../router/decide";
import { timedOutCall } from "../router/timeout";
import { UNDONE, confirmChanged, confirmMoved, confirmSaved } from "../router/templates";
import { keepToEntry } from "./focus";
import type { SessionState } from "./state";
import { fireRouter, normaliseText, type FiredCall } from "./turns";
import { failureLog } from "@/lib/ingest/capture-log";

/** stop: say it and end the turn. answer: say it (when set), then let the LLM reply with `note` in its context. */
export type Outcome = { kind: "stop"; say: string; route: Route["kind"] } | { kind: "answer"; say: string | null; note: string | null; route: Route["kind"] };

/** Upper bound for one DB write on the hot path; past it the user hears an apology instead of silence. */
const DB_TIMEOUT_MS = 4000;

class TimeoutError extends Error {}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    p,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new TimeoutError(`${what} took longer than ${ms} ms`)), Math.max(0, ms));
    }),
  ]).finally(() => clearTimeout(timer));
}

// ---- spoken fallbacks (the router's templates cover the normal paths) ---------------------------

export const say = {
  saved: (table: TableCtx, data: Record<string, unknown>) => confirmSaved({ table, data }),
  undone: () => UNDONE,
  updated: (table: TableCtx | null, patch: Record<string, unknown>) => confirmChanged(table ?? undefined, patch),
  moved: (table: TableCtx) => confirmMoved(table),
  nothingToCorrect: "There's nothing to change yet.",
  saveFailed: "Sorry, I couldn't save that just now. Please try again.",
  nothingToSave: "I didn't catch anything to save. Could you say it again?",
  alreadySettled: "That one's already been sorted.",
  correctFailed: "Sorry, I couldn't change that.",
} as const;

/**
 * Whether a save completes the pending entry. Same rule as decideRoute: Jev's answers_pending = yes with p ≥ the
 * router's minimum; or, with no Jev answers at all, decideRoute only saves while something is pending when the reply
 * deterministically filled what was missing.
 */
function answersPending(call: RouterCall): boolean {
  if (call.answers === null) return true;
  const a = call.answers.answers_pending;
  return !!a && a.choice === "yes" && (a.probabilities.yes ?? a.confidence) >= ANSWERS_PENDING_MIN;
}

function routeInfo(call: RouterCall, route: Route, schemaVersion: string): Record<string, unknown> {
  const alternatives = route.kind === "save" ? route.record.alternatives : route.kind === "clarify" ? route.alternatives : [];
  return {
    model: call.model,
    route: route.kind,
    reason: route.kind === "clarify" ? route.reason : route.kind === "llm" ? route.reason : route.kind === "correct" ? route.action : undefined,
    intent: call.answers?.intent?.choice ?? null,
    answers: call.answers,
    error: call.error,
    errorMessage: call.errorMessage,
    jevMs: call.ms,
    candidates: call.parsed.candidates.map((c) => ({ role: c.role, value: c.value, text: c.text })),
    alternatives,
    schemaVersion,
  };
}

/** Awaits the router call within what is left of the budget measured from `t0`; on overrun gives up and reports a timeout. */
async function awaitCall(state: SessionState, fired: FiredCall, t0: number): Promise<RouterCall> {
  const remaining = state.cfg.jevTimeoutMs - (Date.now() - t0);
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), Math.max(0, remaining));
  });
  const call = await Promise.race([fired.promise, timeout]).finally(() => clearTimeout(timer));
  if (call) return call;
  fired.controller.abort();
  return timedOutCall(fired.turn, fired.parsed, Date.now() - fired.firedAt);
}

export type TurnInput = {
  turnId: string;
  text: string;
  source: TurnSource;
  /** When the user stopped speaking / the text arrived: the start of the Jev budget. */
  t0: number;
  /** The call pre-fired on STT finals, if its text matched. */
  fired?: FiredCall | null;
};

export async function processTurn(state: SessionState, input: TurnInput): Promise<Outcome> {
  const outcome = await routeTurn(state, input);
  return state.focus ? keepToEntry(state, outcome) : outcome;
}

async function routeTurn(state: SessionState, input: TurnInput): Promise<Outcome> {
  const { turnId, text, source, t0 } = input;
  const log = state.turnLog;
  const schema = state.schema.current();

  // Re-fire when nothing matching was pre-fired, or when the pending entry changed since (an RPC confirm, say).
  let fired = input.fired ?? null;
  if (fired && (normaliseText(fired.text) !== normaliseText(text) || fired.turn.pending?.turnId !== state.pending?.turnId)) {
    fired.controller.abort();
    fired = null;
  }
  fired ??= fireRouter(state, turnId, text, source);
  const call = await awaitCall(state, fired, t0);
  log.jev(call);
  state.rememberCall(call);
  const turn = fired.turn;
  state.pushHistory("user", text);

  let route: Route;
  try {
    route = decideRoute({ call, schema, turn, thresholds: state.cfg.thresholds });
  } catch (e) {
    console.warn(`[agent] decideRoute failed on turn ${turnId}: ${(e as Error).message}`);
    route = { kind: "llm", reason: "jev_failed" };
  }
  log.route(turnId, route);
  const info = routeInfo(call, route, schema.version);
  const timings = () => ({ jev: call.ms, waited: Date.now() - t0 });

  const spoken = (text: string, outcome: Outcome): Outcome => {
    state.pushHistory("agent", text);
    return outcome;
  };

  switch (route.kind) {
    case "save": {
      const { record } = route;
      // A session settling one held entry has no other entry to save: the save is always that one.
      const answering = state.pending && (state.focus || answersPending(call)) ? state.pending : null;
      // The entry keeps the turn it started in: a clarified entry's events and record id come from the pending turn.
      const entryTurnId = answering?.turnId ?? turnId;
      try {
        const res = await withTimeout(
          writeRecord({
            tenantId: state.tenantId,
            sessionId: state.sessionId,
            turnId: entryTurnId,
            table: record.table,
            data: record.data,
            source,
            transcript: answering ? `${answering.transcript} / ${text}` : text,
            routeInfo: info,
            confidence: record.confidence,
            timings: timings(),
            answersTurnId: answering?.turnId ?? null,
            heldCaptureId: answering?.captureId ?? null,
            // Only for the table it was set in: a place touched in another table does not stop this one being located.
            placeSet: !!answering?.placeSetIn?.includes(record.table.collectionId),
          }),
          DB_TIMEOUT_MS,
          "saving",
        );
        log.db(turnId);
        // A new, unrelated entry while a question was open means the user moved on: drop the held one.
        const dropped = !answering && state.pending ? state.pending : null;
        state.pending = null;
        if (dropped) discardClarification(state.tenantId, state.sessionId, dropped.turnId).catch((e: unknown) => console.warn(`[agent] discard clarification failed: ${failureLog(e)}`));
        state.last = { recordId: res.recordId, tableKey: record.table.key, data: res.data, turnId: entryTurnId };
        state.rememberRecord(res.recordId, entryTurnId);
        publishIngestEvent(
          state.room,
          ingestEvent({ status: "saved", turnId: entryTurnId, recordId: res.recordId, table: record.table, fields: res.data, confidence: record.confidence, alternatives: record.alternatives, said: route.say }),
        );
        const note = `(System note: the user's entry was already saved to ${record.table.label} and you already told them "${route.say}". Do not mention saving; answer only their question.)`;
        return spoken(route.say, route.alsoAnswer ? { kind: "answer", say: route.say, note, route: "save" } : { kind: "stop", say: route.say, route: "save" });
      } catch (e) {
        log.db(turnId);
        const nothing = e instanceof NothingToSaveError;
        // Settled on the web meanwhile: nothing was saved here, and nothing is waiting any more.
        if (e instanceof AlreadySettledError) {
          state.pending = null;
          return spoken(say.alreadySettled, { kind: "stop", say: say.alreadySettled, route: "save" });
        }
        // The table is at MAX_ROWS_PER_TABLE: the insert trigger refused it. Say so rather than "something went wrong".
        const full = limitErrorMessage(e);
        log.detail(turnId, nothing ? "save_nothing" : "save_failed");
        // Name and code only: the insert's message would carry the entry's values (a place's coordinates).
        console.warn(`[agent] save failed on turn ${turnId}: ${failureLog(e)}`);
        const msg = nothing ? say.nothingToSave : (full ?? say.saveFailed);
        return spoken(msg, { kind: "stop", say: msg, route: "save" });
      }
    }

    case "clarify": {
      const previous = state.pending;
      // Asking again about the same entry keeps what ties it to a held web capture. In a session settling that entry
      // every question is about it, so it also keeps its turn id (the page follows the entry by it).
      if (previous?.captureId && (previous.turnId === route.pending.turnId || state.focus)) {
        route.pending.turnId = previous.turnId;
        route.pending.transcript = previous.transcript;
        route.pending.captureId = previous.captureId;
        route.pending.seeded ??= previous.seeded;
        // A place the person set, changed or cleared stays theirs while the same entry is asked about in the same table.
        if (previous.placeSetIn?.length) route.pending.placeSetIn = [...new Set([...(route.pending.placeSetIn ?? []), ...previous.placeSetIn])];
      }
      state.pending = route.pending;
      if (previous && previous.turnId !== route.pending.turnId) {
        discardClarification(state.tenantId, state.sessionId, previous.turnId).catch((e: unknown) => console.warn(`[agent] discard clarification failed: ${failureLog(e)}`));
      }
      const table = route.pending.tableKey ? (schema.tables.find((t) => t.key === route.pending.tableKey) ?? null) : null;
      // Audit row off the hot path: the question is spoken without waiting for it. A held web capture already has its row.
      if (!route.pending.captureId) recordClarification({ tenantId: state.tenantId, sessionId: state.sessionId, source, pending: route.pending, table, routeInfo: info, confidence: route.alternatives[0]?.probability ?? 0, timings: timings() }).catch((e: Error) =>
        console.warn(`[agent] clarification capture failed on turn ${turnId}: ${failureLog(e)}`),
      );
      publishIngestEvent(
        state.room,
        ingestEvent({ status: "needs_clarification", turnId: route.pending.turnId, table, fields: route.pending.data, confidence: route.alternatives[0]?.probability ?? null, alternatives: route.alternatives, said: route.say }),
      );
      return spoken(route.say, route.alsoAnswer ? { kind: "answer", say: route.say, note: `(System note: you asked the user "${route.say}" about their entry. Answer only their question.)`, route: "clarify" } : { kind: "stop", say: route.say, route: "clarify" });
    }

    case "correct": {
      const last = state.last;
      if (!last) return spoken(say.nothingToCorrect, { kind: "stop", say: say.nothingToCorrect, route: "correct" });
      const lastTable = schema.tables.find((t) => t.key === last.tableKey) ?? null;
      try {
        if (route.action === "undo") {
          const res = await withTimeout(undoRecord(state.tenantId, last.recordId), DB_TIMEOUT_MS, "undo");
          log.db(turnId);
          state.last = null;
          if (res) state.lastUndo = { recordId: res.recordId, batchId: res.batchId, turnId: last.turnId };
          const text = route.say ?? say.undone();
          publishIngestEvent(state.room, ingestEvent({ status: "undone", turnId: last.turnId, recordId: last.recordId, table: lastTable, fields: res?.data ?? last.data, said: text }));
          return spoken(text, { kind: "stop", say: text, route: "correct" });
        }
        // No patch / no target table: the router is asking what to change it to; just ask, write nothing.
        if ((route.action === "change_value" && !route.patch) || (route.action === "move_table" && !route.tableKey)) {
          const text = route.say ?? say.correctFailed;
          return spoken(text, { kind: "stop", say: text, route: "correct" });
        }
        if (route.action === "change_value") {
          const patch = route.patch ?? {};
          const res = await withTimeout(updateRecord(state.tenantId, last.recordId, patch), DB_TIMEOUT_MS, "update");
          log.db(turnId);
          if (!res) return spoken(say.correctFailed, { kind: "stop", say: say.correctFailed, route: "correct" });
          state.last = { ...last, data: res.data };
          const text = route.say ?? say.updated(lastTable, patch);
          publishIngestEvent(state.room, ingestEvent({ status: "updated", turnId: last.turnId, recordId: last.recordId, table: lastTable, fields: res.data, said: text }));
          return spoken(text, { kind: "stop", say: text, route: "correct" });
        }
        const target = route.tableKey ? schema.tables.find((t) => t.key === route.tableKey) : undefined;
        if (!target) return spoken(say.correctFailed, { kind: "stop", say: say.correctFailed, route: "correct" });
        const res = await withTimeout(moveRecord(state.tenantId, last.recordId, target.collectionId, target), DB_TIMEOUT_MS, "move");
        log.db(turnId);
        if (!res) return spoken(say.correctFailed, { kind: "stop", say: say.correctFailed, route: "correct" });
        state.last = { ...last, tableKey: target.key, data: res.data };
        const text = route.say ?? say.moved(target);
        publishIngestEvent(state.room, ingestEvent({ status: "moved", turnId: last.turnId, recordId: last.recordId, table: target, fields: res.data, said: text }));
        return spoken(text, { kind: "stop", say: text, route: "correct" });
      } catch (e) {
        log.db(turnId);
        console.warn(`[agent] correction ${route.action} failed on turn ${turnId}: ${failureLog(e)}`);
        // A locked table or an app row (agent/db/write.ts) is said as it is, not as something going wrong.
        const msg = limitErrorMessage(e) ?? say.correctFailed;
        return spoken(msg, { kind: "stop", say: msg, route: "correct" });
      }
    }

    default:
      return { kind: "answer", say: null, note: null, route: "llm" };
  }
}
