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

test("an older send failing late never brings back a value a later send already carried", () => {
  const p = createEditPatch();
  p.add({ distance: 5, note: "felt good" });
  const a = p.take(); // in flight, hangs
  p.add({ distance: 6 }); // corrected
  const b = p.take(); // sent, succeeds
  assert.equal(b.data.distance, 6);
  assert.equal(p.restore(a), true, "A's other keys come back");
  assert.deepEqual(p.peek(), { note: "felt good" }, "not distance 5: B already sent 6");
});

test("a failed send restores nothing a newer pending value replaces", () => {
  const p = createEditPatch();
  p.add({ distance: 5 });
  const a = p.take();
  p.add({ distance: 7 });
  assert.equal(p.restore(a), false);
  assert.deepEqual(p.peek(), { distance: 7 });
});

test("Save waits for a send in flight: a late failure is restored and sent again before the confirm", async () => {
  const p = createEditPatch();
  const order: string[] = [];
  p.add({ distance: 5 });
  const batch = p.take();
  let fail!: () => void;
  const send = new Promise<void>((_, reject) => (fail = () => reject(new Error("Timed out."))));
  void p.track(send).catch(() => {
    p.restore(batch);
    order.push("restored");
  });
  const save = (async () => {
    await p.idle();
    order.push(`flush ${JSON.stringify(p.take().data)}`);
    order.push("confirm");
  })();
  fail();
  await save;
  assert.deepEqual(order, ["restored", 'flush {"distance":5}', "confirm"]);
});
