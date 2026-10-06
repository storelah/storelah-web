/**
 * processTurn: one user turn, spoken or typed, from transcript to outcome.
 *
 *   router call (pre-fired on STT finals, or fired now) ─▶ await ≤ remaining AGENT_JEV_TIMEOUT_MS budget
 *     ─▶ decideRoute (pure) ─▶ save → writeRecord │ clarify → keep pending │ correct → undo/update/move │ llm
 *     ─▶ event on ingest.events (fire-and-forget)  ─▶ Outcome: what to say, and whether the LLM should answer too
 *
 * The activity ring (agent.activity): Thinking while Jev is awaited, Saving during each write, Fixing for the whole
 * correction route.
 *
 * The caller speaks the outcome: the voice hook says it and throws StopResponse, the submit_text RPC says it or asks the
 * LLM. Every await here is bounded and every failure becomes a spoken fallback or an LLM turn; nothing can hang a turn.
 */
import type { Intent, Route, RouterCall, TableCtx, TurnSource } from "../contracts";
import { NothingToSaveError, discardClarification, moveRecord, recordClarification, undoRecord, updateRecord, writeRecord } from "../db/write";
import { ACTIVITY_LINE, during } from "../livekit/activity";
import { ingestEvent, publishIngestEvent } from "../livekit/events";
import { ANSWERS_PENDING_MIN, decideRoute } from "../router/decide";
import { timedOutCall } from "../router/timeout";
import { UNDONE, confirmChanged, confirmMoved, confirmSaved } from "../router/templates";
import { forcedCall } from "./handoff";
import { plausibleEntry } from "./turn-filter";
import type { SessionState } from "./state";
import { fireRouter, normaliseText, type FiredCall } from "./turns";

/** stop: say it (nothing when `say` is empty) and end the turn. answer: say it (when set), then let the LLM reply with `note` in its context. */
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
  /** The intent already decided elsewhere (a web capture handed off to the agent): used instead of Jev's. */
  forceIntent?: Intent;
};

export async function processTurn(state: SessionState, input: TurnInput): Promise<Outcome> {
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
  const answered = await during(state.activity, "thinking", () => awaitCall(state, fired, t0), ACTIVITY_LINE.understanding);
  const call = input.forceIntent ? forcedCall(answered, input.forceIntent, text) : answered;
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
      const answering = state.pending && answersPending(call) ? state.pending : null;
      // The entry keeps the turn it started in: a clarified entry's events and record id come from the pending turn.
      const entryTurnId = answering?.turnId ?? turnId;
      try {
        const write = () =>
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
          });
        const res = await during(state.activity, "saving", () => withTimeout(write(), DB_TIMEOUT_MS, "saving"), record.table.label);
        log.db(turnId);
        // A new, unrelated entry while a question was open means the user moved on: drop the held one.
        const dropped = !answering && state.pending ? state.pending : null;
        state.pending = null;
        if (dropped) discardClarification(state.tenantId, state.sessionId, dropped.turnId).catch((e: Error) => console.warn(`[agent] discard clarification failed: ${e.message}`));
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
        log.detail(turnId, nothing ? "save_nothing" : "save_failed");
        console.warn(`[agent] save failed on turn ${turnId}: ${(e as Error).message}`);
        const msg = nothing ? say.nothingToSave : say.saveFailed;
        return spoken(msg, { kind: "stop", say: msg, route: "save" });
      }
    }

    case "clarify": {
      const previous = state.pending;
      // The noise/echo filter has already dropped fragments, so real speech is always answered with its question. Only a
      // plausible entry is also logged as a needs_confirmation capture in Logs: one with a parsed value (amount, quantity,
      // date), a table the router is confident about, or the open question asked again. A vague sentence ("went to the
      // gym" with no clear table) is asked about but leaves no row, so a hallucinated transcript can't fill Logs.
      const plausible = plausibleEntry(call, route, previous?.turnId ?? null, state.cfg.thresholds.table);
      if (!plausible) log.detail(turnId, "clarify:not_logged");
      state.pending = route.pending;
      if (previous && previous.turnId !== route.pending.turnId) {
        discardClarification(state.tenantId, state.sessionId, previous.turnId).catch((e: Error) => console.warn(`[agent] discard clarification failed: ${e.message}`));
      }
      const table = route.pending.tableKey ? (schema.tables.find((t) => t.key === route.pending.tableKey) ?? null) : null;
      // Audit row off the hot path: the question is spoken without waiting for it.
      if (plausible) recordClarification({ tenantId: state.tenantId, sessionId: state.sessionId, source, pending: route.pending, table, routeInfo: info, confidence: route.alternatives[0]?.probability ?? 0, timings: timings() }).catch((e: Error) =>
        console.warn(`[agent] clarification capture failed on turn ${turnId}: ${e.message}`),
      );
      publishIngestEvent(
        state.room,
        ingestEvent({ status: "needs_clarification", turnId: route.pending.turnId, table, fields: route.pending.data, confidence: route.alternatives[0]?.probability ?? null, alternatives: route.alternatives, said: route.say }),
      );
      return spoken(route.say, route.alsoAnswer ? { kind: "answer", say: route.say, note: `(System note: you asked the user "${route.say}" about their entry. Answer only their question.)`, route: "clarify" } : { kind: "stop", say: route.say, route: "clarify" });
    }

    case "correct": {
      const fixing = state.activity?.begin("fixing");
      try {
        return await correct(route);
      } finally {
        fixing?.();
      }
    }

    default:
      return { kind: "answer", say: null, note: null, route: "llm" };
  }

  /** The correction route (undo / change a value / move), shown as Fixing on the activity ring. */
  async function correct(route: Extract<Route, { kind: "correct" }>): Promise<Outcome> {
    const last = state.last;
    if (!last) return spoken(say.nothingToCorrect, { kind: "stop", say: say.nothingToCorrect, route: "correct" });
    const lastTable = schema.tables.find((t) => t.key === last.tableKey) ?? null;
    try {
      if (route.action === "undo") {
        const res = await during(state.activity, "saving", () => withTimeout(undoRecord(state.tenantId, last.recordId), DB_TIMEOUT_MS, "undo"), lastTable?.label);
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
        const res = await during(state.activity, "saving", () => withTimeout(updateRecord(state.tenantId, last.recordId, patch), DB_TIMEOUT_MS, "update"), lastTable?.label);
        log.db(turnId);
        if (!res) return spoken(say.correctFailed, { kind: "stop", say: say.correctFailed, route: "correct" });
        state.last = { ...last, data: res.data };
        const text = route.say ?? say.updated(lastTable, patch);
        publishIngestEvent(state.room, ingestEvent({ status: "updated", turnId: last.turnId, recordId: last.recordId, table: lastTable, fields: res.data, said: text }));
        return spoken(text, { kind: "stop", say: text, route: "correct" });
      }
      const target = route.tableKey ? schema.tables.find((t) => t.key === route.tableKey) : undefined;
      if (!target) return spoken(say.correctFailed, { kind: "stop", say: say.correctFailed, route: "correct" });
      const res = await during(state.activity, "saving", () => withTimeout(moveRecord(state.tenantId, last.recordId, target.collectionId, target), DB_TIMEOUT_MS, "move"), target.label);
      log.db(turnId);
      if (!res) return spoken(say.correctFailed, { kind: "stop", say: say.correctFailed, route: "correct" });
      state.last = { ...last, tableKey: target.key, data: res.data };
      const text = route.say ?? say.moved(target);
      publishIngestEvent(state.room, ingestEvent({ status: "moved", turnId: last.turnId, recordId: last.recordId, table: target, fields: res.data, said: text }));
      return spoken(text, { kind: "stop", say: text, route: "correct" });
    } catch (e) {
      log.db(turnId);
      console.warn(`[agent] correction ${route.action} failed on turn ${turnId}: ${(e as Error).message}`);
      return spoken(say.correctFailed, { kind: "stop", say: say.correctFailed, route: "correct" });
    }
  }
}
