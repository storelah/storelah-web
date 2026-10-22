import assert from "node:assert/strict";
import { test } from "node:test";

import {
  doneAtNow,
  donePatch,
  flagItem,
  doneRule,
  flagRule,
  isDone,
  markDoneLabel,
  markedDoneText,
  markingLabel,
  undonePatch,
} from "../src/records/mark-done";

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
  assert.equal(markingLabel(rule), "Marking Paid, tap to cancel");
  assert.equal(markingLabel(flagRule({ doneField: "done" })!), "Marking Done, tap to cancel");
});

test("flagRule: a widget's done flag, and when, from its config; null without a doneField", () => {
  assert.deepEqual(flagRule({ doneField: "done", doneAtField: "done_at" }), {
    field: "done",
    value: true,
    label: "Done",
    atField: "done_at",
    atType: "datetime",
  });
  assert.deepEqual(flagRule({ doneField: "done" }), { field: "done", value: true, label: "Done" });
  assert.equal(flagRule({}), null);
});

test("a flag's patch sets it and when; undoing clears both, whatever was there before", () => {
  const at = "2026-10-21T01:41:00.000Z";
  const rule = flagRule({ doneField: "done", doneAtField: "done_at" })!;
  assert.deepEqual(donePatch(rule, at), { done: true, done_at: at });
  assert.deepEqual(undonePatch(rule), { done: false, done_at: null });
  assert.deepEqual(undonePatch(rule, "anything"), { done: false, done_at: null });
  assert.deepEqual(donePatch(flagRule({ doneField: "done" })!, at), { done: true });
  assert.deepEqual(undonePatch(flagRule({ doneField: "done" })!), { done: false });
  assert.equal(isDone(rule, true), true);
  assert.equal(isDone(rule, false), false);
  assert.equal(markedDoneText(rule, "Call the bank"), "Call the bank marked Done");
});

test("doneAtNow: the app's local ISO form with its offset, the same instant", () => {
  const at = new Date("2026-10-21T14:45:44.853Z");
  assert.equal(doneAtNow(at), "2026-10-21T22:45:44+08:00");
  assert.equal(Date.parse(doneAtNow(at)), Date.parse("2026-10-21T14:45:44Z"));
});

test("a date done-at field takes the day of the moment only; undoing clears it", () => {
  const fields = [
    { key: "done", type: "boolean" },
    { key: "done_on", type: "date" },
  ];
  const rule = flagRule({ doneField: "done", doneAtField: "done_on" }, fields)!;
  assert.equal(rule.atType, "date");
  // 01:00 in KL on the 22nd is still the 21st in UTC: the app's day is written.
  const at = doneAtNow(new Date("2026-10-21T17:00:00Z"));
  assert.deepEqual(donePatch(rule, at), { done: true, done_on: "2026-10-22" });
  assert.deepEqual(undonePatch(rule), { done: false, done_on: null });
  // A datetime field on the same table keeps the whole moment.
  const dt = flagRule({ doneField: "done", doneAtField: "done_at" }, [
    ...fields,
    { key: "done_at", type: "datetime" },
  ])!;
  assert.deepEqual(donePatch(dt, at), { done: true, done_at: "2026-10-22T01:00:00+08:00" });
  assert.deepEqual(undonePatch(dt), { done: false, done_at: null });
});

test("flagItem: how a flag's patch leaves the to-do in a widget's rows; nothing for a select rule", () => {
  const rule = flagRule({ doneField: "done", doneAtField: "done_at" })!;
  const at = "2026-10-21T22:00:00+08:00";
  assert.deepEqual(flagItem(rule, donePatch(rule, at)), { done: true, doneAt: at });
  assert.deepEqual(flagItem(rule, undonePatch(rule)), { done: false, doneAt: null });
  const bare = flagRule({ doneField: "done" })!;
  assert.deepEqual(flagItem(bare, donePatch(bare, at)), { done: true, doneAt: null });
  const status = doneRule({ statusField: "status", doneValue: "paid" }, [
    select("status", [{ value: "paid", label: "Paid" }]),
  ])!;
  assert.equal(flagItem(status, donePatch(status)), undefined);
});
