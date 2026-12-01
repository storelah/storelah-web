/**
 * A capture step in the words the capture card shows (packages/shared/src/capture/capture-stage.ts), with the table
 * once it is known, the app a routed entry went to, and how a card that ended without a save reads.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { CARD_STAGES, cardStage, routedApp, stepLabel, unsavedOf } from "../src/capture/capture-stage";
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

test("the capture card's three checkpoints, each with its word while it works and once done", () => {
  assert.deepEqual(
    CARD_STAGES.map((s) => [s.now, s.done]),
    [
      ["Sending", "Sent"],
      ["Understanding", "Understood"],
      ["Saving", "Saved"],
    ],
  );
});

test("the card works toward a checkpoint from the capture's real steps, and is past the last only once saved", () => {
  // On its way to the server (or waiting in the outbox): sending.
  assert.equal(cardStage({ state: "sending" }), 0);
  assert.equal(cardStage({ state: "sending", stage: "routed" }), 0);
  // Heard and worked out, the app not decided yet (a held entry's closest table is no decision): understanding.
  assert.equal(cardStage({ state: "thinking", stage: null }), 1);
  assert.equal(cardStage({ state: "thinking" }), 1);
  for (const stage of ["transcribing", "understanding", "deciding", "filing"] as const) {
    assert.equal(cardStage({ state: "thinking", stage }), 1, stage);
  }
  // The app is decided ("Saving to To-do"): saving, until the save lands.
  for (const stage of ["routed", "extracting", "saving"] as const) {
    assert.equal(cardStage({ state: "thinking", stage }), 2, stage);
  }
  // Reading a held entry's closest table (filed, no app decided) is still understanding; a routed one is saving.
  assert.equal(cardStage({ state: "thinking", stage: "extracting", stageDetail: { table: "Expenses", app: "Money" } }), 1);
  assert.equal(cardStage({ state: "thinking", stage: "extracting", stageDetail: routedAt }), 2);
  assert.equal(cardStage({ state: "filed", stage: "saving" }), 3);
  assert.equal(cardStage({ state: "filed" }), 3);
  // Ended without a save: where it stopped.
  assert.equal(cardStage({ state: "failed", stage: "understanding" }), 1);
  assert.equal(cardStage({ state: "failed", stage: "routed" }), 2);
});

test("a spoken change, a refused one, one aimed at a locked number and words that fit no app (round 76, v99)", () => {
  const changed = { recordId: "r1", name: "Chicken rice", collectionId: "c1", table: "Expenses", app: "Expenses", appSlug: "expenses", before: { amount: 12 }, after: { amount: 15 } };
  assert.equal(captureOutcome({ status: "saved", decision: { changed: { ...changed, applied: true } } }), "changed");
  assert.equal(captureOutcome({ status: "failed", decision: { changed: { ...changed, applied: false } } }), "change_locked");
  assert.equal(captureOutcome({ status: "failed", decision: { changeRefused: { reason: "notFound" } } }), "change_refused");
  assert.equal(captureOutcome({ status: "failed", decision: { noPlace: true } }), "no_place");
  // A saved entry, or a held one, is never "changed" without the change applied.
  assert.equal(captureOutcome({ status: "saved", decision: { changed: { ...changed, applied: false } } }), null);
  assert.equal(captureOutcome({ status: "needs_confirmation", decision: { noPlace: true } }), null);
  const card = (capture: Record<string, unknown>) => ({ result: { capture } }) as unknown as Parameters<typeof unsavedOf>[0];
  assert.deepEqual(unsavedOf(card({ status: "failed", decision: { changeRefused: { reason: "notFound" } } })), {
    state: "refused",
    text: "Couldn't find what to change. Open it and change it there.",
  });
  // The write policy or the table's rules: fixed words (CHANGE_REFUSED), never the validator's or the server's own text.
  assert.deepEqual(unsavedOf(card({ status: "failed", decision: { changeRefused: { reason: "policy" } }, error: "Change it with Change your numbers." })), {
    state: "refused",
    text: "This one is kept by the app. Open it to see what can change.",
  });
  assert.deepEqual(unsavedOf(card({ status: "failed", decision: { changeRefused: { reason: "invalid" } }, error: "amount: must be at least 0" })), {
    state: "refused",
    text: "That change doesn't fit this entry. Open it and change it there.",
  });
  assert.deepEqual(unsavedOf(card({ status: "failed", decision: { changed: { ...changed, applied: false } } })), { state: "refused", text: "Nothing changed yet. Check it and confirm." });
  // Fits no app waits on the person ("Where should this go?"): never drawn as a failure.
  assert.deepEqual(unsavedOf(card({ status: "failed", decision: { noPlace: true } })), { state: "needs", text: "Fits no app" });
});
