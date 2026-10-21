import assert from "node:assert/strict";
import { test } from "node:test";

import { donePatch, doneRule, isDone, markDoneLabel, markedDoneText, undonePatch } from "../src/records/mark-done";

const select = (key: string, choices: { value: string; label: string }[]) => ({
  key,
  type: "select" as const,
  options: { choices },
});
const bills = [
  { key: "payee", type: "text" as const, options: {} },
  select("status", [
    { value: "unpaid", label: "Unpaid" },
    { value: "paid", label: "Paid" },
  ]),
];
const doses = [
  select("state", [
    { value: "due", label: "Due" },
    { value: "taken", label: "Taken" },
  ]),
];

test("doneRule: reads the field, value and the choice's own label from the config, whatever they are called", () => {
  assert.deepEqual(doneRule({ statusField: "status", doneValue: "paid" }, bills), {
    field: "status",
    value: "paid",
    label: "Paid",
  });
  assert.deepEqual(doneRule({ statusField: "state", doneValue: "taken" }, doses), {
    field: "state",
    value: "taken",
    label: "Taken",
  });
});

test("doneRule: null when the table cannot mark entries done", () => {
  assert.equal(doneRule({}, bills), null);
  assert.equal(doneRule({ statusField: "status" }, bills), null);
  assert.equal(doneRule({ doneValue: "paid" }, bills), null);
  assert.equal(doneRule({ statusField: "status", doneValue: "" }, bills), null);
  // Not a choice of the field, a field that is gone, a field that is not a select.
  assert.equal(doneRule({ statusField: "status", doneValue: "done" }, bills), null);
  assert.equal(doneRule({ statusField: "stage", doneValue: "paid" }, bills), null);
  assert.equal(doneRule({ statusField: "payee", doneValue: "paid" }, bills), null);
});

test("doneRule: a choice without a label is named by its value", () => {
  const rule = doneRule({ statusField: "s", doneValue: "ok" }, [select("s", [{ value: "ok", label: "" }])]);
  assert.equal(rule?.label, "ok");
});

test("the patch writes the status field only; undoing puts back what was there", () => {
  const rule = doneRule({ statusField: "status", doneValue: "paid" }, bills)!;
  assert.deepEqual(donePatch(rule), { status: "paid" });
  assert.deepEqual(undonePatch(rule, "unpaid"), { status: "unpaid" });
  assert.deepEqual(undonePatch(rule, null), { status: null });
  assert.deepEqual(undonePatch(rule, undefined), { status: null });
});

test("isDone compares the stored value with the done value", () => {
  const rule = doneRule({ statusField: "status", doneValue: "paid" }, bills)!;
  assert.equal(isDone(rule, "paid"), true);
  assert.equal(isDone(rule, "unpaid"), false);
  assert.equal(isDone(rule, null), false);
});

test("the words name the entry and the done choice's label", () => {
  const rule = doneRule({ statusField: "status", doneValue: "paid" }, bills)!;
  assert.equal(markDoneLabel(rule, "TNB"), "Mark TNB Paid");
  assert.equal(markedDoneText(rule, "TNB"), "TNB marked Paid");
});
