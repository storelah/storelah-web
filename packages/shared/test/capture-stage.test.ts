/**
 * A capture step in the words the capture card shows (packages/shared/src/capture/capture-stage.ts), with the table
 * once it is known, and the app a routed entry went to.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { routedApp, stepLabel } from "../src/capture/capture-stage";

const at = { table: "Expenses", app: "Money" };
const routedAt = { table: "Expenses", app: "Money", appSlug: "money", collectionId: "col-1" };

test("capture stage: the card names each step in words, with the table once it is known", () => {
  assert.equal(stepLabel("transcribing"), "Working out what you said");
  assert.equal(stepLabel("understanding"), "Understanding what you want");
  assert.equal(stepLabel("deciding"), "Understanding what you want");
  assert.equal(stepLabel("filing", at), "Filing in Expenses");
  assert.equal(stepLabel("filing", { app: "Money" }), "Filing in Money");
  assert.equal(stepLabel("filing", null), "Choosing where it goes");
  assert.equal(stepLabel("routed", routedAt), "Saved to Money");
  assert.equal(stepLabel("routed", { table: "Expenses" }), "Saved to Expenses");
  assert.equal(stepLabel("extracting", at), "Filling in the details");
  assert.equal(stepLabel("saving", at), "Saving to Expenses");
  assert.equal(stepLabel("saving"), "Saving");
  assert.equal(stepLabel(null), "Working on it");
});

test("capture stage: a routed entry names its app, else its table, else nothing", () => {
  assert.equal(routedApp(routedAt), "Money");
  assert.equal(routedApp({ table: "Expenses", app: null }), "Expenses");
  assert.equal(routedApp(null), null);
});
