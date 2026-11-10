/**
 * A capture step in the words the capture card shows (packages/shared/src/capture/capture-stage.ts), with the table
 * once it is known, the app a routed entry went to, and how a card that ended without a save reads.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { routedApp, stepLabel, unsavedOf } from "../src/capture/capture-stage";
import { captureOutcome } from "../src/capture/held-reason";

const at = { table: "Expenses", app: "Money" };
const routedAt = { table: "Expenses", app: "Money", appSlug: "money", collectionId: "col-1" };

test("capture stage: the card names each step in words, with the table once it is known", () => {
  assert.equal(stepLabel("transcribing"), "Working out what you said");
  assert.equal(stepLabel("understanding"), "Understanding what you want");
  assert.equal(stepLabel("deciding"), "Understanding what you want");
  assert.equal(stepLabel("filing", at), "Choosing where to save");
  assert.equal(stepLabel("filing", { app: "Money" }), "Choosing where to save");
  assert.equal(stepLabel("filing", null), "Choosing where to save");
  // Routed is not saved: it says where it is going, never "Saved".
  assert.equal(stepLabel("routed", routedAt), "Saving to Money");
  assert.equal(stepLabel("routed", { table: "Expenses" }), "Saving to Expenses");
  assert.equal(stepLabel("routed", null), "Saving…");
  assert.equal(stepLabel("extracting", at), "Filling in the details");
  assert.equal(stepLabel("saving", at), "Saving to Expenses");
  assert.equal(stepLabel("saving"), "Saving…");
  assert.equal(stepLabel(null), "Saving…");
});

test("capture stage: a routed entry names its app, else its table, else nothing", () => {
  assert.equal(routedApp(routedAt), "Money");
  assert.equal(routedApp({ table: "Expenses", app: null }), "Expenses");
  assert.equal(routedApp(null), null);
});

test("capture stage: a card that ended unsaved says what it waits for, or that it was discarded, and only a failure failed", () => {
  assert.deepEqual(unsavedOf({ needs: "choose" }), { state: "needs", text: "Choose where to save" });
  assert.deepEqual(unsavedOf({ needs: "details" }), { state: "needs", text: "Add details" });
  assert.deepEqual(unsavedOf({ discarded: true }), { state: "discarded", text: "Discarded" });
  assert.deepEqual(unsavedOf({ discarded: false }), { state: "failed", text: "Couldn't save" });
  assert.deepEqual(unsavedOf({}), { state: "failed", text: "Couldn't save" });
});

test("a card that only asks a yes or no reads as its Notifications row: Check this", () => {
  const result = { capture: { decision: { repeatsAlready: { sourceId: "s1", name: "Salary", payday: true } }, collectionId: "col-1" } };
  const card = { needs: "details", result } as unknown as Parameters<typeof unsavedOf>[0];
  assert.deepEqual(unsavedOf(card), { state: "needs", text: "Check this" });
  assert.deepEqual(unsavedOf({ needs: "details" }), { state: "needs", text: "Add details" });
});

test("the mic only adds: a refused change says so in full, as a warning, never a failure", () => {
  const refused = { capture: { status: "failed", decision: { editRefused: { p: 0.9 } }, collectionId: null } };
  const card = { result: refused } as unknown as Parameters<typeof unsavedOf>[0];
  assert.deepEqual(unsavedOf(card), { state: "refused", text: "The mic only adds. To change something, open it and edit it." });
  assert.equal(captureOutcome(refused.capture), "edit_refused");
  // A plain failure, a held entry or a saved one has no outcome past its status.
  assert.equal(captureOutcome({ status: "failed", decision: {} }), null);
  assert.equal(captureOutcome({ status: "needs_confirmation", decision: { editRefused: { p: 0.9 } } }), null);
  const plain = { result: { capture: { status: "failed", decision: {}, collectionId: null } } } as unknown as Parameters<typeof unsavedOf>[0];
  assert.deepEqual(unsavedOf(plain), { state: "failed", text: "Couldn't save" });
});
