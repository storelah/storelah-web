/**
 * What a row keeps when it moves to another of its app's open tables (records/move.ts movedRow), To-do's Work and
 * Personal first: the drawer's move (PATCH with `collectionId`) and the voice agent's write the same row.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { movedRow } from "../src/records/move";
import { tableDataOf } from "../src/templates/data-view";
import { appConfigOf } from "../src/templates/spec";
import { TO_DO_SPEC } from "../src/templates/todo";

const TODAY = "2026-11-15";
const data = tableDataOf(appConfigOf(TO_DO_SPEC));
const fields = (key: "work" | "personal") => TO_DO_SPEC.collections.find((c) => c.key === key)!.fields;
const to = (key: "work" | "personal") => ({ fields: fields(key), data: data[key] });

test("a Work to-do moved to Personal drops its type and keeps the rest", () => {
  const standup = { what: "Standup", type: "meeting", date: "2026-11-16", time: "10:00", done: false };
  assert.deepEqual(movedRow(fields("work"), to("personal"), standup, TODAY), { data: { what: "Standup", date: "2026-11-16", time: "10:00", done: false }, dropped: ["type"] });
});

test("a Personal to-do moved to Work is a Task, unless the move says its type", () => {
  const dentist = { what: "Dentist", date: "2026-11-19", time: "15:00" };
  assert.deepEqual(movedRow(fields("personal"), to("work"), dentist, TODAY).data, { what: "Dentist", date: "2026-11-19", time: "15:00", type: "task" });
  assert.equal(movedRow(fields("personal"), to("work"), dentist, TODAY, { type: "meeting" }).data.type, "meeting");
  // What the move clears is cleared, and an add form's default fills it again.
  assert.deepEqual(movedRow(fields("personal"), to("work"), dentist, TODAY, { time: null, type: "" }).data, { what: "Dentist", date: "2026-11-19", type: "task" });
});

test("the drawer's move and the voice agent's write the same row, both ways", () => {
  const rows = { work: { what: "Fix the login bug", type: "task", date: "2026-11-13", done: false }, personal: { what: "Call Mum", date: TODAY, time: "20:00", done: true } };
  for (const [from, dest] of [["work", "personal"], ["personal", "work"]] as const) {
    const row = rows[from];
    // The drawer sends the values it shows, in the new table's fields; the voice agent sends none.
    const shown = Object.fromEntries(Object.entries(row).filter(([k]) => fields(dest).some((f) => f.key === k)));
    assert.deepEqual(movedRow(fields(from), to(dest), row, TODAY, shown), movedRow(fields(from), to(dest), row, TODAY), `${from} to ${dest}`);
  }
});

test("values find a field of the same kind in another table, a select only its choices, and today stands for itself", () => {
  const spend = [
    { key: "item", type: "text" as const, options: {} },
    { key: "amount", type: "currency" as const, options: {} },
    { key: "category", type: "select" as const, options: { choices: [{ value: "food", label: "Food" }] } },
  ];
  const income = [
    { key: "source", type: "text" as const, options: {} },
    { key: "amount", type: "currency" as const, options: {} },
    { key: "date", type: "date" as const, options: {} },
  ];
  const add = { title: "Add money in", editTitle: "Edit money in", fields: [{ field: "source" }, { field: "date", default: "today" }, { field: "gone", default: 1 }] };
  assert.deepEqual(movedRow(spend, { fields: income, data: { add } }, { item: "Bonus", amount: 300, category: "food" }, TODAY), {
    data: { amount: 300, source: "Bonus", date: TODAY },
    dropped: ["category"],
  });
  // A table with no data config keeps what it has a field for, and nothing more.
  assert.deepEqual(movedRow(income, { fields: spend }, { source: "Bonus", amount: 3, date: TODAY }, TODAY), { data: { amount: 3, item: "Bonus" }, dropped: ["date"] });
});
