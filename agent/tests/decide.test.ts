/** decideRoute on synthetic Jev answers: every route, thresholds and margins, Jev failure, pending merges, corrections. */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { RouterThresholds } from "../config";
import { NONE_FITS, type JevAnswer, type PendingRecord, type Route, type RouterCall, type TurnState } from "../contracts";
import { parseValues } from "../extract/parse";
import { timedOutCall } from "../router/timeout";
import { decideRoute } from "../router/decide";
import { ASK_MOVE_TABLE, UNDONE } from "../router/templates";
import { CLOCK, SCHEMA, TODAY, tableKeyOf } from "./fixtures/schema";
import { UTTERANCES, turnFor } from "./fixtures/utterances";

const T: RouterThresholds = { table: 0.6, margin: 0.2, label: 0.5, intent: 0.5, pick: 0.6 };
const EXP = tableKeyOf("expenses");
const GRO = tableKeyOf("grocery_list");

/** A Choice answer from a distribution: the choice is the most likely option. */
function ans(probabilities: Record<string, number>): JevAnswer {
  const choice = Object.entries(probabilities).sort((a, b) => b[1] - a[1])[0][0];
  return { choice, probabilities, confidence: 0.9 };
}
/** Table answer from collection keys (or none_fits). */
function tables(p: Record<string, number>): JevAnswer {
  return ans(Object.fromEntries(Object.entries(p).map(([k, v]) => [k === NONE_FITS ? k : tableKeyOf(k), v])));
}
const intent = (choice: string, p = 0.95) => ans({ [choice]: p, [choice === "other" ? "query" : "other"]: 1 - p });

function turn(text: string, extra: Partial<TurnState> = {}): TurnState {
  return { turnId: "t-1", transcript: text, source: "text", history: [], pending: null, last: null, today: TODAY, now: CLOCK.now, ...extra };
}
function call(t: TurnState, answers: Record<string, JevAnswer> | null, error: RouterCall["error"] = null): RouterCall {
  return { turnId: t.turnId, transcript: t.transcript, parsed: parseValues(t.transcript, CLOCK), answers, error, model: answers ? "test" : null, ms: 10 };
}
function decide(t: TurnState, answers: Record<string, JevAnswer> | null, thresholds = T): Route {
  return decideRoute({ call: call(t, answers), schema: SCHEMA, turn: t, thresholds });
}
function expectKind<K extends Route["kind"]>(r: Route, kind: K): Extract<Route, { kind: K }> {
  assert.equal(r.kind, kind, `expected ${kind}, got ${JSON.stringify(r)}`);
  return r as Extract<Route, { kind: K }>;
}

test("confident ingest saves with labels, date default and a short confirmation", () => {
  const t = turn("lunch twelve bucks lah");
  const r = expectKind(decide(t, { intent: intent("ingest"), table: tables({ expenses: 0.9, grocery_list: 0.05, [NONE_FITS]: 0.05 }), [`label:${EXP}:category`]: ans({ food: 0.8, other: 0.2 }) }), "save");
  assert.equal(r.record.table.collectionKey, "expenses");
  assert.equal(r.record.data.amount, 12);
  assert.equal(r.record.data.category, "food");
  assert.equal(r.record.data.date, TODAY);
  assert.equal(r.record.data.note, "lunch");
  assert.equal(r.record.confidence, 0.8);
  assert.equal(r.alsoAnswer, false);
  assert.equal(r.say, "Saved 12 ringgit to Expenses.");
  assert.equal(r.record.alternatives[0].tableKey, EXP);
});

test("ingest_and_query saves and lets the LLM answer", () => {
  const r = expectKind(decide(turn("lunch 15 ringgit, how much have I spent today?"), { intent: intent("ingest_and_query"), table: tables({ expenses: 0.9, [NONE_FITS]: 0.1 }) }), "save");
  assert.equal(r.alsoAnswer, true);
});

test("a label below T_label or not_mentioned is left empty", () => {
  const r = expectKind(decide(turn("petrol 80 ringgit"), { intent: intent("ingest"), table: tables({ expenses: 0.9 }), [`label:${EXP}:category`]: ans({ transport: 0.45, other: 0.4, bills: 0.15 }), [`label:${EXP}:payment_method`]: ans({ not_mentioned: 0.9, cash: 0.1 }) }), "save");
  assert.equal(r.record.data.category, null);
  assert.equal(r.record.data.payment_method, null);
});

test("table below T_table clarifies with the top candidates", () => {
  const r = expectKind(decide(turn("eggs 8 ringgit"), { intent: intent("ingest"), table: tables({ expenses: 0.5, grocery_list: 0.3, [NONE_FITS]: 0.2 }) }), "clarify");
  assert.equal(r.reason, "low_confidence");
  assert.deepEqual(r.pending.candidateKeys, [EXP, GRO]);
  assert.equal(r.say, "Expenses or Grocery list?");
  assert.equal(r.pending.tableKey, null);
});

test("a close call (margin below T_margin) clarifies even above T_table", () => {
  const r = expectKind(decide(turn("eggs 8 ringgit"), { intent: intent("ingest"), table: tables({ expenses: 0.55, grocery_list: 0.45 }) }, { ...T, table: 0.5 }), "clarify");
  assert.equal(r.reason, "close_call");
  // and saves once the margin is allowed
  expectKind(decide(turn("eggs 8 ringgit"), { intent: intent("ingest"), table: tables({ expenses: 0.55, grocery_list: 0.45 }) }, { ...T, table: 0.5, margin: 0.05 }), "save");
});

test("none_fits on top clarifies openly", () => {
  const r = expectKind(decide(turn("bought stuff"), { intent: intent("ingest"), table: tables({ [NONE_FITS]: 0.9, expenses: 0.06, notes: 0.04 }) }), "clarify");
  assert.equal(r.reason, "none_fits");
  assert.equal(r.say, "Which table should I save that to?");
});

test("a missing required amount asks for it and keeps the table", () => {
  const r = expectKind(decide(turn("bought stuff"), { intent: intent("ingest"), table: tables({ expenses: 0.9 }) }), "clarify");
  assert.equal(r.reason, "missing_fields");
  assert.equal(r.pending.tableKey, EXP);
  assert.deepEqual(r.pending.missing, ["amount"]);
  assert.equal(r.say, "How much was it?");
});

test("two amounts: ambiguous without a pick, resolved by a confident pick", () => {
  const t = turn("12 ringgit and 40 ringgit");
  const a = expectKind(decide(t, { intent: intent("ingest"), table: tables({ expenses: 0.9 }) }), "clarify");
  assert.equal(a.reason, "ambiguous_value");
  assert.equal(a.say, "Was it 12 ringgit or 40 ringgit?");
  const low = expectKind(decide(t, { intent: intent("ingest"), table: tables({ expenses: 0.9 }), "pick:amount": ans({ c0: 0.45, c1: 0.55 }) }), "clarify");
  assert.equal(low.reason, "ambiguous_value");
  const s = expectKind(decide(t, { intent: intent("ingest"), table: tables({ expenses: 0.9 }), "pick:amount": ans({ c0: 0.1, c1: 0.9 }) }), "save");
  assert.equal(s.record.data.amount, 40);
});

test("queries and chatter go to the LLM", () => {
  assert.deepEqual(decide(turn("how much did I spend on food this week"), { intent: intent("query"), table: tables({ [NONE_FITS]: 0.9 }) }), { kind: "llm", reason: "query" });
  assert.deepEqual(decide(turn("thanks"), { intent: intent("other"), table: tables({ [NONE_FITS]: 0.9 }) }), { kind: "llm", reason: "other" });
});

test("low intent: ingest-looking input clarifies, the rest goes to the LLM", () => {
  const r = expectKind(decide(turn("40"), { intent: ans({ ingest: 0.4, query: 0.35, other: 0.25 }), table: tables({ expenses: 0.5, [NONE_FITS]: 0.5 }) }), "clarify");
  assert.equal(r.reason, "low_confidence");
  assert.deepEqual(decide(turn("hmm I wonder"), { intent: ans({ ingest: 0.3, query: 0.3, other: 0.4 }), table: tables({ [NONE_FITS]: 1 }) }), { kind: "llm", reason: "low_intent" });
});

test("Jev failure or timeout: clarify ingest-looking input, else LLM", () => {
  const t = turn("40");
  const r = expectKind(decideRoute({ call: timedOutCall(t, parseValues("40", CLOCK), 800), schema: SCHEMA, turn: t, thresholds: T }), "clarify");
  assert.equal(r.reason, "jev_unavailable");
  assert.equal(r.say, "Which table should I save that to?");
  const q = turn("how much did I spend this week");
  assert.deepEqual(decideRoute({ call: call(q, null, "error"), schema: SCHEMA, turn: q, thresholds: T }), { kind: "llm", reason: "jev_failed" });
});

// ---------- Pending clarifications ----------

const pendingMissingAmount = UTTERANCES.find((u) => u.id === "pend-1")!;
const pendingTwoTables = UTTERANCES.find((u) => u.id === "pend-3")!;
const pendingOneTable = UTTERANCES.find((u) => u.id === "pend-5")!;

test("pending: a reply with the missing amount completes and saves the entry", () => {
  const t = turnFor(pendingMissingAmount);
  const r = expectKind(decide(t, { intent: intent("ingest"), answers_pending: ans({ yes: 0.9, no: 0.1 }), table: tables({ expenses: 0.8 }) }), "save");
  assert.equal(r.record.data.amount, 12);
  assert.equal(r.record.data.category, "food");
  assert.equal(r.record.data.note, "lunch at the mamak");
});

test("pending: picking one of the offered tables re-reads the original entry", () => {
  const t = turnFor(pendingTwoTables);
  const r = expectKind(decide(t, { intent: intent("ingest"), answers_pending: ans({ yes: 0.85, no: 0.15 }), table: tables({ expenses: 0.45, grocery_list: 0.25, [NONE_FITS]: 0.3 }) }), "save");
  assert.equal(r.record.table.collectionKey, "expenses");
  assert.equal(r.record.data.amount, 8);
  assert.equal(r.record.data.note, "eggs");
});

test("pending: \"yes\" to a single offered table saves there", () => {
  const t = turnFor(pendingOneTable);
  const r = expectKind(decide(t, { intent: intent("ingest"), answers_pending: ans({ yes: 0.9, no: 0.1 }), table: tables({ [NONE_FITS]: 0.8, workouts: 0.2 }) }), "save");
  assert.equal(r.record.table.collectionKey, "workouts");
  assert.equal(r.record.data.duration, 45);
});

test("pending: a reply that still lacks the value asks again, keeping the original turn id", () => {
  const t = turnFor(pendingMissingAmount);
  t.transcript = "at the mamak near the office";
  const r = expectKind(decide(t, { intent: intent("ingest"), answers_pending: ans({ yes: 0.7, no: 0.3 }), table: tables({ expenses: 0.8 }) }), "clarify");
  assert.equal(r.reason, "missing_fields");
  assert.equal(r.pending.turnId, "pending-turn");
  assert.equal(r.pending.transcript, "lunch at the mamak");
});

test("pending: not an answer → handled as a new utterance", () => {
  const t = turnFor(UTTERANCES.find((u) => u.id === "pend-4")!);
  assert.deepEqual(decide(t, { intent: intent("query"), answers_pending: ans({ yes: 0.1, no: 0.9 }), table: tables({ [NONE_FITS]: 0.9 }) }), { kind: "llm", reason: "query" });
});

test("pending + Jev down: a reply filling the missing amount still saves; anything else repeats the question", () => {
  const t = turnFor(pendingMissingAmount);
  expectKind(decideRoute({ call: call(t, null, "timeout"), schema: SCHEMA, turn: t, thresholds: T }), "save");
  const t2 = { ...t, transcript: "hmm" };
  const r = expectKind(decideRoute({ call: call(t2, null, "timeout"), schema: SCHEMA, turn: t2, thresholds: T }), "clarify");
  assert.equal(r.reason, "jev_unavailable");
  assert.equal(r.say, "How much was it?");
});

// ---------- Corrections ----------

const withLast = (id: string) => turnFor(UTTERANCES.find((u) => u.id === id)!);

test("correction: undo", () => {
  const r = expectKind(decide(withLast("cor-2"), { intent: intent("correction"), correction_kind: ans({ undo: 0.9, change_value: 0.05, move_table: 0.05 }), table: tables({ expenses: 0.5, [NONE_FITS]: 0.5 }) }), "correct");
  assert.equal(r.action, "undo");
  assert.equal(r.say, UNDONE);
});

test("correction: change_value patches only what was said", () => {
  const r = expectKind(decide(withLast("cor-1"), { intent: intent("correction"), correction_kind: ans({ change_value: 0.9, undo: 0.1 }), table: tables({ expenses: 0.9 }), [`label:${EXP}:category`]: ans({ not_mentioned: 0.9, food: 0.1 }) }), "correct");
  assert.equal(r.action, "change_value");
  assert.deepEqual(r.patch, { amount: 50 });
  assert.equal(r.say, "Changed to 50 ringgit.");
  const d = expectKind(decide(withLast("cor-5"), { intent: intent("correction"), correction_kind: ans({ change_value: 0.9, undo: 0.1 }), table: tables({ expenses: 0.9 }) }), "correct");
  assert.deepEqual(d.patch, { date: "2026-10-04" });
});

test("correction: move_table to a confident other table, else ask which", () => {
  const r = expectKind(decide(withLast("cor-3"), { intent: intent("correction"), correction_kind: ans({ move_table: 0.9, undo: 0.1 }), table: tables({ income: 0.8, expenses: 0.15, [NONE_FITS]: 0.05 }) }), "correct");
  assert.equal(r.action, "move_table");
  assert.equal(r.tableKey, tableKeyOf("income"));
  assert.equal(r.say, "Moved to Income.");
  const unsure = expectKind(decide(withLast("cor-7"), { intent: intent("correction"), correction_kind: ans({ move_table: 0.9, undo: 0.1 }), table: tables({ grocery_list: 0.4, notes: 0.35, expenses: 0.25 }) }), "correct");
  assert.equal(unsure.tableKey, undefined);
  assert.equal(unsure.say, ASK_MOVE_TABLE);
});

test("correction without a saved entry goes to the LLM", () => {
  assert.deepEqual(decide(turn("undo that"), { intent: intent("correction"), table: tables({ [NONE_FITS]: 1 }) }), { kind: "llm", reason: "other" });
});

test("thresholds come from the input, not constants", () => {
  const a = { intent: intent("ingest"), table: tables({ expenses: 0.9 }) };
  expectKind(decide(turn("petrol 80 ringgit"), a), "save");
  expectKind(decide(turn("petrol 80 ringgit"), a, { ...T, table: 0.95 }), "clarify");
  expectKind(decide(turn("petrol 80 ringgit"), { ...a, intent: intent("ingest", 0.7) }, { ...T, intent: 0.8 }), "clarify");
});

// A session settling one held entry (the record button's drawer): every on-topic reply is about that entry.
const HELD: PendingRecord = { turnId: "held:x", transcript: "Three hundred. Pay now.", tableKey: null, candidateKeys: [EXP, GRO], data: {}, missing: [], question: "Expenses or Grocery list?", createdAt: 0, captureId: "x" };

test("focused: a reply Jev does not read as an answer still stays on the held entry", () => {
  const t = turn("can you also add category?", { turnId: "v2", pending: HELD, focused: true });
  const r = decide(t, { intent: intent("ingest", 0.66), answers_pending: ans({ no: 0.7, yes: 0.3 }), table: tables({ expenses: 0.34, [NONE_FITS]: 0.29, grocery_list: 0.27 }) });
  assert.ok(r.kind === "clarify" || r.kind === "save", `expected the held entry to be asked about or saved, got ${r.kind}`);
  if (r.kind === "clarify") assert.equal(r.pending.turnId, "held:x");
});

test("focused: naming the table saves the held entry", () => {
  const t = turn("expenses", { turnId: "v3", pending: HELD, focused: true });
  const r = expectKind(decide(t, { intent: intent("ingest"), answers_pending: ans({ no: 0.6, yes: 0.4 }), table: tables({ expenses: 0.93, [NONE_FITS]: 0.07 }) }), "save");
  assert.equal(r.record.table.collectionKey, "expenses");
  assert.equal(r.record.data.amount, 300);
});

test("focused: a plain question is left to the guard rail (never a new entry)", () => {
  const t = turn("what's the weather like?", { turnId: "v4", pending: HELD, focused: true });
  expectKind(decide(t, { intent: intent("query"), answers_pending: ans({ no: 0.9, yes: 0.1 }), table: tables({ [NONE_FITS]: 0.95, expenses: 0.05 }) }), "llm");
});

test("not focused: the same off-question reply is a new entry, as before", () => {
  const t = turn("can you also add category?", { turnId: "v2", pending: HELD });
  const r = decide(t, { intent: intent("ingest", 0.66), answers_pending: ans({ no: 0.7, yes: 0.3 }), table: tables({ expenses: 0.34, [NONE_FITS]: 0.29, grocery_list: 0.27 }) });
  if (r.kind === "clarify") assert.notEqual(r.pending.turnId, "held:x");
});
