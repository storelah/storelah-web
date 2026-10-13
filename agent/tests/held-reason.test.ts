/**
 * Why a held capture is held (src/lib/held-reason.ts): a routed entry the pipeline could not fill in (decision.unfilled)
 * reads as "Missing details" and asks for the fields its row leaves empty; a pick-a-table hold stays "Pick an app".
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Field } from "@/lib/db/schema";
import { heldMissing, heldReason } from "@/lib/held-reason";

const field = (key: string, type: Field["type"]): Field => ({ id: key, tenantId: "t", collectionId: "col-1", key, label: key, type, required: false, options: {}, description: "", position: 0 });
const fields = [field("item", "text"), field("amount", "currency"), field("date", "date")];

test("held reason: a routed entry that could not be filled in is 'Missing details', asking for its empty fields", () => {
  const capture = { decision: { unfilled: "nothing_found" }, collectionId: "col-1", entries: [{ date: "2026-10-14" }] };
  assert.deepEqual(heldReason(capture), { kind: "missing", short: "Missing details" });
  assert.deepEqual(heldMissing(capture, fields), { keys: ["item", "amount"], question: "What should be saved?", any: true });
  // Every value there (invalid, or the table was full): every field, to check them.
  assert.deepEqual(heldMissing({ ...capture, entries: [{ item: "x", amount: 1, date: "2026-10-14" }] }, fields)?.keys, ["item", "amount", "date"]);
});

test("held reason: not sure of the table is still 'Pick an app'; unfilled needs the table it was routed to", () => {
  assert.deepEqual(heldReason({ decision: { suggestions: [] }, collectionId: "col-1" }), { kind: "place", short: "Pick an app" });
  assert.equal(heldMissing({ decision: { unfilled: "extract_failed" }, collectionId: null }), null);
});
