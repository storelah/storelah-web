/**
 * Why a held capture is held (packages/shared/src/capture/held-reason.ts): a routed entry the pipeline could not fill in (decision.unfilled)
 * is a "missing" hold (its Notifications row reads "Add details") and asks for the fields its row leaves empty (every
 * field when its values could not be saved); a pick-a-table hold stays a "place" hold ("Choose where to save").
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { FieldDTO as Field } from "../src/domain/dto";
import { heldMissing, heldPlaces, heldReason, placeName, repeatsHold, repeatsQuestion, unreadHold } from "../src/capture/held-reason";

const field = (key: string, type: Field["type"]): Field => ({ id: key, tenantId: "t", collectionId: "col-1", key, label: key, type, required: false, options: {}, description: "", position: 0 });
const fields = [field("item", "text"), field("amount", "currency"), field("date", "date")];

test("held reason: a routed entry that could not be filled in is a 'missing' hold, asking for its empty fields", () => {
  const capture = { decision: { unfilled: "nothing_found" }, collectionId: "col-1", entries: [{ date: "2026-10-14" }] };
  assert.deepEqual(heldReason(capture), { kind: "missing" });
  assert.deepEqual(heldMissing(capture, fields), { keys: ["item", "amount"], question: "What should be saved?", any: true });
  // Every value there (invalid, or the table was full): every field, to check them.
  assert.deepEqual(heldMissing({ ...capture, entries: [{ item: "x", amount: 1, date: "2026-10-14" }] }, fields)?.keys, ["item", "amount", "date"]);
  // Values that could not be saved (invalid, or the table full): every field, even with one left empty.
  for (const unfilled of ["no_usable_values", "table_full"]) {
    assert.deepEqual(heldMissing({ ...capture, decision: { unfilled }, entries: [{ item: "x", amount: "lots" }] }, fields)?.keys, ["item", "amount", "date"]);
  }
});

test("held reason: not sure of the table is still a 'place' hold; unfilled needs the table it was routed to", () => {
  assert.deepEqual(heldReason({ decision: { suggestions: [] }, collectionId: "col-1" }), { kind: "place" });
  assert.equal(heldMissing({ decision: { unfilled: "extract_failed" }, collectionId: null }), null);
});

test("held places: suggestions best first, one per table; an older hold offers its own table", () => {
  const suggestions = [
    { collectionId: "a", appName: "Money", label: "Expenses", probability: 0.4 },
    { collectionId: "b", appName: "Gym", label: "Workouts", probability: 0.7 },
    { collectionId: "a", appName: "Money", label: "Expenses", probability: 0.3 },
  ];
  assert.deepEqual(heldPlaces({ decision: { suggestions }, collectionId: null }).map((p) => p.collectionId), ["b", "a"]);
  assert.deepEqual(heldPlaces({ decision: {}, collectionId: "c", entries: [{ item: "x" }] }), [{ collectionId: "c", appName: "", label: "", probability: 0, entries: [{ item: "x" }] }]);
  assert.deepEqual(heldPlaces({ decision: {}, collectionId: null }), []);
  assert.equal(placeName("Money", "Expenses"), "Money › Expenses");
  assert.equal(placeName("Expenses", "Expenses"), "Expenses");
});

test("held reason: a routed number that reads two ways ('1299' or 12.99) asks which, naming both readings", () => {
  const capture = { decision: { decimalsRecovered: [{ field: "amount", from: 1299, to: 12.99 }] }, collectionId: "col-1", entries: [{ item: "phone", amount: 12.99 }] };
  assert.deepEqual(heldReason(capture), { kind: "missing" });
  assert.deepEqual(heldMissing(capture, fields), { keys: ["amount"], question: "Was the amount 12.99 or 1299?" });
  assert.equal(heldMissing({ ...capture, decision: { decimalsRecovered: [{ field: "amount", from: 1850, to: 18.5 }] } })?.question, "Was it 18.50 or 1850?");
  // Not a hold on a known table: nothing to ask.
  assert.equal(heldMissing({ ...capture, collectionId: null }), null);
});

test("held reason: a reading in a currency with three decimals shows all three (KWD 1.299)", () => {
  const capture = { decision: { decimalsRecovered: [{ field: "amount", from: 1299, to: 1.299, digits: 3 }] }, collectionId: "col-1" };
  assert.equal(heldMissing(capture, fields)?.question, "Was the amount 1.299 or 1299?");
  assert.equal(heldMissing({ ...capture, decision: { decimalsRecovered: [{ field: "amount", from: 1200, to: 1.2, digits: 3 }] } }, fields)?.question, "Was the amount 1.200 or 1200?");
  // An older capture without digits: every decimal the reading has, never rounded to two.
  assert.equal(heldMissing({ ...capture, decision: { decimalsRecovered: [{ field: "amount", from: 1299, to: 1.299 }] } }, fields)?.question, "Was the amount 1.299 or 1299?");
});

test("held reason: an entry whose details could not be read at all is an unread hold, in its table only", () => {
  const capture = { decision: { unfilled: "extract_failed" }, collectionId: "col-1", entries: [] };
  assert.equal(unreadHold(capture), true);
  assert.deepEqual(heldMissing(capture, fields), { keys: ["item", "amount", "date"], question: "What should be saved?", any: true });
  assert.equal(unreadHold({ ...capture, collectionId: null }), false);
  assert.equal(unreadHold({ ...capture, decision: { unfilled: "nothing_found" } }), false);
  assert.equal(unreadHold({ decision: { suggestions: [] }, collectionId: null }), false);
});

test("held reason: money in named like a source the app adds by itself asks before adding it, with no fields", () => {
  const capture = { decision: { repeatsAlready: { sourceId: "s", name: "Salary", payday: true } }, collectionId: "col-1", entries: [{ item: "Salary masuk", amount: 3300 }] };
  assert.deepEqual(heldReason(capture), { kind: "missing" });
  assert.deepEqual(heldMissing(capture, fields), { keys: [], question: "Your salary is added by itself on payday. Add this one too?" });
  assert.equal(repeatsQuestion({ name: "Rental from Ali", payday: false }), "Your rental from Ali is added by itself each month. Add this one too?");
  assert.equal(repeatsQuestion({ name: "ASB dividend", payday: false }), "Your ASB dividend is added by itself each month. Add this one too?");
});

test("held reason: only an entry held in its table to ask if it counts twice is a repeats hold", () => {
  const capture = { decision: { repeatsAlready: { sourceId: "s1", name: "Salary", payday: true } }, collectionId: "col-1" };
  assert.equal(repeatsHold(capture), true);
  assert.equal(repeatsHold({ ...capture, collectionId: null }), false);
  assert.equal(repeatsHold({ decision: { unfilled: "extract_failed" }, collectionId: "col-1" }), false);
});
