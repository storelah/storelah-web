/** The one Jev request: which questions are asked when, option limits, and the state text. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { CORRECTION_KINDS, INTENTS, NONE_FITS, NOT_MENTIONED, type TurnState } from "../contracts";
import { parseValues } from "../extract/parse";
import { buildRouterQuestions, routerState, valueWords } from "../router/questions";
import { MAX_TABLES, toTableCtx } from "../router/tables";
import { CLOCK, COLLECTIONS, SCHEMA, TODAY, tableKeyOf } from "./fixtures/schema";
import { UTTERANCES, turnFor } from "./fixtures/utterances";

function turn(text: string, extra: Partial<TurnState> = {}): TurnState {
  return { turnId: "t", transcript: text, source: "voice", history: [], pending: null, last: null, today: TODAY, now: CLOCK.now, ...extra };
}
const build = (t: TurnState) => buildRouterQuestions(SCHEMA, t, parseValues(t.transcript, CLOCK));

test("intent, table and every select label are always asked", () => {
  const q = build(turn("lunch 12 ringgit"));
  assert.deepEqual(Object.keys(q.intent.criteria), [...INTENTS]);
  assert.deepEqual(Object.keys(q.table.criteria), [...SCHEMA.tables.map((t) => t.key), NONE_FITS]);
  const exp = tableKeyOf("expenses");
  assert.ok(q[`label:${exp}:category`]);
  assert.ok(q[`label:${exp}:payment_method`]);
  assert.ok(q[`label:${tableKeyOf("workouts")}:type`]);
  assert.ok(q[`label:${tableKeyOf("todos")}:priority`]);
  assert.ok(Object.keys(q[`label:${exp}:category`].criteria).includes(NOT_MENTIONED));
  assert.equal(Object.keys(q).filter((k) => k.startsWith("label:")).length, 5);
  assert.match(String(q.table.criteria[exp]), /Expenses \(Money app\).*Amount, Category/);
});

test("answers_pending only with a pending question; correction_kind only after a save", () => {
  const plain = build(turn("40"));
  assert.equal(plain.answers_pending, undefined);
  assert.equal(plain.correction_kind, undefined);
  const pend = build(turnFor(UTTERANCES.find((u) => u.id === "pend-1")!));
  assert.deepEqual(Object.keys(pend.answers_pending.criteria), ["yes", "no"]);
  assert.match(pend.answers_pending.instructions, /How much was it\?/);
  const cor = build(turnFor(UTTERANCES.find((u) => u.id === "cor-1")!));
  assert.deepEqual(Object.keys(cor.correction_kind.criteria), [...CORRECTION_KINDS]);
});

test("pick questions appear only when several candidates share a role", () => {
  assert.equal(build(turn("lunch 12 ringgit yesterday"))["pick:amount"], undefined);
  const two = build(turn("12 ringgit and 40 ringgit, yesterday or kelmarin"));
  assert.deepEqual(Object.keys(two["pick:amount"].criteria), ["c0", "c1"]);
  assert.match(String(two["pick:amount"].criteria.c1), /40.*"40 ringgit"/);
  assert.deepEqual(Object.keys(two["pick:date"].criteria), ["c2", "c3"]);
  assert.equal(build(turn("lunch 12 ringgit"))["pick:amount"], undefined);
});

test("every question stays within Jev's 255 options, even with a huge schema", () => {
  const many = Array.from({ length: 300 }, (_, i) => ({ ...COLLECTIONS[i % COLLECTIONS.length], id: `c-${i}`, key: `k${i}` }));
  const tables = toTableCtx(many, { requireAmount: true });
  assert.equal(tables.length, MAX_TABLES);
  const q = buildRouterQuestions({ ...SCHEMA, tables }, turn("lunch 12 ringgit"), parseValues("lunch 12 ringgit", CLOCK));
  for (const [k, v] of Object.entries(q)) assert.ok(Object.keys(v.criteria).length <= 255, `${k} has too many options`);
  assert.equal(Object.keys(q.table.criteria).length, 255);
});

test("toTableCtx: keys t0.., required = required fields + first currency field", () => {
  assert.deepEqual(SCHEMA.tables.map((t) => t.key).slice(0, 3), ["t0", "t1", "t2"]);
  assert.deepEqual(SCHEMA.tables.find((t) => t.collectionKey === "expenses")!.requiredFieldKeys, ["amount"]);
  assert.deepEqual(SCHEMA.tables.find((t) => t.collectionKey === "workouts")!.requiredFieldKeys, []);
  assert.deepEqual(toTableCtx(COLLECTIONS, { requireAmount: false })[0].requiredFieldKeys, []);
});

test("routerState: today, history, pending, last entry, and the utterance last and marked", () => {
  const t = turnFor(UTTERANCES.find((u) => u.id === "pend-1")!);
  const s = routerState(SCHEMA, { ...t, last: { recordId: "r", tableKey: tableKeyOf("workouts"), data: { type: "run", distance: 5 } } }, parseValues(t.transcript, CLOCK));
  assert.match(s, /^Today is Monday 2026-10-05\./);
  assert.match(s, /Agent: How much was it\?/);
  assert.match(s, /Waiting for an answer: about the entry "lunch at the mamak" the agent asked "How much was it\?"/);
  assert.match(s, /Entry the agent saved last: Workouts: Type "run", Distance 5\./);
  assert.ok(s.trimEnd().endsWith(`NEW UTTERANCE (answer every question about this): "twelve ringgit"`));
});

test("valueWords: a saved place reads as its words in the router state, never [object Object] or its coordinates", () => {
  const place = { label: "Taman Tasik Titiwangsa", lat: 3.1789, lng: 101.7036 };
  assert.equal(valueWords(place, { type: "location" }), '"Taman Tasik Titiwangsa"');
  assert.equal(valueWords("KLCC Park", { type: "location" }), '"KLCC Park"', "an older value stored as text");
  assert.equal(valueWords(place), '"Taman Tasik Titiwangsa"', "an object without its field is read as a place");
  assert.equal(valueWords("nasi lemak", { type: "text" }), '"nasi lemak"');
  assert.equal(valueWords(12, { type: "currency" }), "12");
});

test("a place with no name never puts its coordinates in the router state or a spoken reply", async () => {
  process.env.DATABASE_URL ??= "postgres://unused@127.0.0.1:1/unused";
  const { speakValue } = await import("../llm/tools");
  const { deviceLocation } = await import("@storelah/shared/location");
  const nameless = deviceLocation({ lat: 3.1789, lng: 101.7036 });
  assert.equal(valueWords(nameless, { type: "location" }), "");
  assert.doesNotMatch(valueWords(nameless), /\d+\.\d{3,}/);
  const field = { key: "where", label: "Where", type: "location", options: {} } as never;
  assert.equal(speakValue(field, nameless), "");
  assert.doesNotMatch(speakValue(field, "3.17890, 101.70360"), /\d+\.\d{3,}/);
  assert.equal(speakValue(field, { label: "KLCC Park", lat: 3.15, lng: 101.71 }), "KLCC Park");
});

test("round 97: a note's row line reads its plain words, never its marks or bullets", async () => {
  process.env.DATABASE_URL ??= "postgres://unused@127.0.0.1:1/unused";
  const { speakValue } = await import("../llm/tools");
  const notes = { key: "notes", label: "Notes", type: "text", options: {} } as never;
  assert.equal(speakValue(notes, "- Book the venue\n- Lunch for **12 people**\n- Share the *Offsite plan* by **Thursday**"), "Book the venue · Lunch for 12 people · Share the Offsite plan by Thursday".slice(0, 80));
  assert.equal(speakValue(notes, "<u>Bring</u> the receipt"), "Bring the receipt");
  // A name keeps its words as stored.
  const what = { key: "what", label: "What", type: "text", options: {} } as never;
  assert.equal(speakValue(what, "Call **Ali**"), "Call **Ali**");
});
