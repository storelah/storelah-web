import assert from "node:assert/strict";
import { test } from "node:test";

import { createEditPatch } from "../src/voice/edit-patch";

test("a failed revise gives its edits back, values typed since win", () => {
  const p = createEditPatch();
  p.add({ distance: 5, note: "a" });
  const sent = p.take();
  p.add({ note: "b" });
  assert.equal(p.restore(sent), true);
  assert.deepEqual(p.peek(), { distance: 5, note: "b" });
});

test("edit, pick another table, then the first revise fails: nothing of the old table comes back", () => {
  const p = createEditPatch();
  p.add({ date: "2026-10-19", where: { label: "Titiwangsa" } });
  const sent = p.take();
  p.clear(); // the person picked table B
  p.add({ amount: 12 }); // typed under B
  assert.equal(p.restore(sent), false);
  assert.deepEqual(p.peek(), { amount: 12 });
});
