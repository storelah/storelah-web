// How Data lists a table with a `data` config, and what its read-only rows say: `poc.html` tableModel and SHEETS.locked.
import assert from "node:assert/strict";
import { test } from "node:test";

import { applyCommand } from "../src/money/commands";
import { commitmentUntil, countsIn, lockedRowSheet, planUntil, rowGot } from "../src/money/draft";
import {
  addedByWord,
  columnWidths,
  listsOf,
  matchTableRows,
  shownCell,
  shownValue,
  tableDataOf,
  tableModel,
  whenCell,
  type TableField,
} from "../src/templates/data-view";
import { appConfigOf } from "../src/templates/spec";
import { TO_DO_SPEC } from "../src/templates/todo";
import { EXPENSES_V2 } from "./expenses-v2";
import { ainaCommands, rm } from "./money-fixtures";

const data = tableDataOf(appConfigOf(EXPENSES_V2));
const columns = (key: string) => EXPENSES_V2.collections.find((c) => c.key === key)!.fields as readonly TableField[];
const facts = ainaCommands();

test("an app with no data config has no tables here", () => {
  assert.deepEqual(tableDataOf(null), {});
  assert.deepEqual(tableDataOf({ engine: {} }), {});
  assert.deepEqual(Object.keys(data), ["expenses", "income", "commitments", "plan"]);
});

test("a cell reads as the prototype shows it", () => {
  const money: TableField = { key: "amount", type: "currency", options: { currency: "MYR" } };
  assert.equal(shownCell(money, 8.5), "8.50");
  assert.equal(shownCell(money, 3300), "3,300.00");
  assert.equal(shownCell(money, -200), "−200.00");
  assert.equal(shownCell({ key: "d", type: "date", options: {} }, "2026-11-05"), "5 Nov 2026");
  assert.equal(shownCell({ key: "k", type: "number", options: { unit: "%" } }, 20), "20%");
  assert.equal(shownCell({ key: "c", type: "select", options: { choices: [{ value: "food", label: "Food" }] } }, "food"), "Food");
  assert.equal(shownCell({ key: "w", type: "text", options: {} }, "Nasi lemak"), "Nasi lemak");
  assert.equal(shownCell({ key: "w", type: "text", options: {} }, null), "");
});

test("a value on its own, out of its column, says its RM", () => {
  const money: TableField = { key: "amount", type: "currency", options: { currency: "MYR" } };
  assert.equal(shownValue(money, 32), "RM 32.00");
  assert.equal(shownValue(money, -200), "−RM 200.00");
  assert.equal(shownValue(money, null), "");
  assert.equal(shownValue({ key: "c", type: "select", options: { choices: [{ value: "food", label: "Food" }] } }, "food"), "Food");
});

test("a table's columns, order and cells come from its data config", () => {
  const spending = tableModel(columns("expenses"), data.expenses, [
    { id: "a", seq: 1, source: "form", data: { item: "Roti", amount: 3, category: "food", date: "2026-11-14" } },
    { id: "b", seq: 2, source: "form", data: { item: "Grab", amount: 14, category: "transport", date: "2026-11-15" } },
    { id: "c", seq: 3, source: "form", data: { item: "Kopi", amount: 4.5, category: "food", date: "2026-11-14" } },
  ], null);
  assert.deepEqual(spending.columns.map((c) => c.label), ["What", "Amount (RM)", "Category", "Date"]);
  assert.deepEqual(spending.columns.map((c) => c.right), [false, true, false, false]);
  // By date, then entry, newest first.
  assert.deepEqual(spending.rows.map((r) => r.cells[0]), ["Grab", "Kopi", "Roti"]);
  assert.deepEqual(spending.rows[1].cells, ["Kopi", "4.50", "Food", "14 Nov 2026"]);
  assert.equal(spending.rows[1].said, "Kopi, Amount (RM) 4.50, Category Food, Date 14 Nov 2026");
});

test("a note in a column is one line of its plain words (round 97)", () => {
  const spends = { ...data.expenses, columns: [...data.expenses.columns, { field: "notes" }] };
  const model = tableModel(
    columns("expenses"),
    spends,
    [
      {
        id: "a",
        seq: 1,
        source: "form",
        data: {
          item: "Lunch",
          amount: 12,
          category: "food",
          date: "2026-11-14",
          notes: "- With **Wei**\n- *Paid* back",
        },
      },
    ],
    null,
  );
  assert.equal(model.rows[0].cells.at(-1), "With Wei · Paid back");
});

test("Money in says who added a row, and its minus", () => {
  assert.equal(addedByWord("app"), "App");
  assert.equal(addedByWord("form"), "You");
  assert.equal(addedByWord("mcp"), "You");
  const model = tableModel(columns("income"), data.income, [
    { id: "a", seq: 1, source: "app", data: { source: "Salary", amount: 3300, date: "2026-10-25" } },
    { id: "b", seq: 2, source: "form", data: { source: "Unpaid leave", amount: -200, date: "2026-10-25" } },
  ], null);
  assert.deepEqual(model.rows[0].cells, ["Unpaid leave", "−200.00", "25 Oct 2026", "You"]);
  assert.deepEqual(model.rows[1].cells, ["Salary", "3,300.00", "25 Oct 2026", "App"]);
  assert.equal(model.rows[1].app, true);
  assert.equal(model.rows[0].app, false);
});

test("a commitment's On and Until come from the engine, and Ongoing is a word to find", () => {
  const rows = facts.commitments.map((c, i) => ({ id: c.id, seq: i + 1, source: "app", data: { what: c.what, amount: (c.amount ?? 0) / 100, day: String(c.day), from: c.from, until: c.until } }));
  const model = tableModel(columns("commitments"), data.commitments, rows, facts);
  assert.deepEqual(model.columns.map((c) => c.label), ["What", "Amount (RM)", "Due", "From", "Until"]);
  // Newest entry first.
  assert.equal(model.rows[0].seq, rows.length);
  const rent = model.rows.find((r) => r.cells[0] === "Rent")!;
  assert.equal(rent.cells[2], "1st");
  assert.equal(rent.cells[4], "Ongoing");
  assert.ok(matchTableRows(model.rows, "ongoing").some((r) => r.cells[0] === "Rent"));
  assert.deepEqual(matchTableRows(model.rows, "RENT").map((r) => r.cells[0]), ["Rent"]);
  assert.equal(matchTableRows(model.rows, "  ").length, rows.length);
  assert.equal(matchTableRows(model.rows, "nothing like it").length, 0);
});

test("a commitment's Until is the day before a newer row of its name, else its own", () => {
  const list = [
    { id: "a", what: "Rent", amount: rm(700), day: 1, from: "2026-06-25", until: "2026-09-30" },
    { id: "b", what: "rent", amount: rm(750), day: 1, from: "2026-09-25", until: null },
    { id: "c", what: "Phone", amount: rm(50), day: 3, from: "2026-06-25", until: "2026-12-31" },
  ];
  assert.equal(commitmentUntil(list, list[0]), "2026-09-24");
  assert.equal(commitmentUntil(list, list[1]), null);
  assert.equal(commitmentUntil(list, list[2]), "2026-12-31");
});

test("a Plan row's From shows where its month shows, and runs to the day before the next", () => {
  const plan = [...facts.plan].sort((a, b) => a.from.localeCompare(b.from));
  assert.equal(planUntil(facts, plan[plan.length - 1]), null);
  // Revision 10's column: the amount saved, in ringgit as the table keeps it.
  const rows = plan.map((p, i) => ({ id: p.id, seq: i + 1, source: "app", data: { from: p.from, save: 254 } }));
  const model = tableModel(columns("plan"), data.plan, rows, facts);
  assert.deepEqual(model.columns.map((c) => c.label), ["From", "Until", "Savings (RM)"]);
  assert.deepEqual(model.columns.map((c) => c.right), [false, false, true]);
  assert.equal(model.rows[0].cells[1], "Ongoing");
  assert.equal(model.rows[0].cells[2], "254.00");
});

test("the first column keeps 160 to 220, and a search never moves the widths", () => {
  const measure = (text: string) => text.length * 10;
  const widths = columnWidths(
    [{ label: "What" }, { label: "Amount (RM)" }],
    [{ cells: ["Roti", "3.00"] }, { cells: ["A very long name for a thing she bought today", "1,000.00"] }],
    measure,
  );
  assert.equal(widths[0], 220);
  assert.equal(widths[1], 140);
  assert.equal(columnWidths([{ label: "What" }], [{ cells: ["Roti"] }], measure)[0], 160);
  // To-do's What stops at 200 (poc.html tdDataView).
  assert.equal(columnWidths([{ label: "What" }], [{ cells: ["Email Aisyah the pricing deck by Friday"] }], measure, 200)[0], 200);
});

test("a commitment's sheet says what deleting it recounts", () => {
  const rent = facts.commitments.find((c) => c.what === "Rent")!;
  const sheet = lockedRowSheet(facts, "commitments", rent.id)!;
  assert.equal(sheet.title, "Rent");
  assert.deepEqual(sheet.rows.map(([k]) => k), ["Amount", "Due", "From", "Until"]);
  assert.equal(sheet.rows[0][1], "RM 750.00");
  assert.equal(sheet.rows[3][1], "Ongoing");
  assert.equal(sheet.canDelete, true);
  const result = applyCommand(facts, { kind: "deleteRow", table: "commitments", id: rent.id }, "person");
  assert.ok(result.ok);
  assert.match(sheet.note, new RegExp(`^Deleting it recounts Kept in .*${(result.ok && result.recounts?.at(-1)) || ""}\\.$`));
});

test("the first Plan row can't be deleted, and a later one says what the savings go back to", () => {
  const first = [...facts.plan].sort((a, b) => a.from.localeCompare(b.from))[0];
  const one = lockedRowSheet(facts, "plan", first.id)!;
  assert.equal(one.title, "Plan");
  assert.equal(one.canDelete, false);
  assert.equal(one.note, "");

  const later = { ...facts, plan: [...facts.plan, { id: "later", from: "2026-12-25", save: rm(300) }] };
  const sheet = lockedRowSheet(later, "plan", "later")!;
  assert.equal(sheet.canDelete, true);
  // Aina's first row, from before revision 10, says the amount its share came to in its first month (20% of RM 1,450).
  assert.equal(sheet.note, "Deleting it puts your savings back to RM 290 a month.");
  assert.deepEqual(sheet.rows, [
    ["From", "25 Dec 2026"],
    ["Until", "Ongoing"],
    ["Savings", "RM 300 a month"],
  ]);
  assert.equal(lockedRowSheet(later, "plan", "gone"), null);
});

test("what she got on a row the app added counts its top-ups and one-offs", () => {
  const posted = facts.postings.find((p) => p.kind === "repeat" && !facts.postings.some((o) => o.of === p.recordId))!;
  const row = facts.moneyIn.find((m) => m.id === posted.recordId)!;
  assert.equal(rowGot(facts, row.id), row.amount);
  const withTopUp = {
    ...facts,
    moneyIn: [...facts.moneyIn, { id: "t", what: "Top-up", amount: rm(500), date: row.date }],
    postings: [...facts.postings, { recordId: "t", sourceId: "s", natural: row.date, kind: "topup" as const, of: row.id }],
  };
  assert.equal(rowGot(withTopUp, row.id), (row.amount ?? 0) + rm(500));
  // Asked from the top-up, it's the row it sits beside.
  assert.equal(rowGot(withTopUp, "t"), (row.amount ?? 0) + rm(500));
});

test("money from an earlier pay month says which it counts in", () => {
  assert.equal(countsIn(facts, facts.today), null);
  assert.equal(countsIn(facts, "2026-10-01"), "October");
});

test("To-do's Data: open ones first, then by day and time, undated last; When joins the day and its time; Priority on both lists", () => {
  const todo = tableDataOf(appConfigOf(TO_DO_SPEC));
  const work = TO_DO_SPEC.collections.find((c) => c.key === "work")!.fields as readonly TableField[];
  const row = (seq: number, data: Record<string, unknown>) => ({ id: String(seq), seq, source: "form", data });
  const model = tableModel(work, todo.work, [
    row(1, { what: "Plan the team offsite", priority: "low" }),
    row(2, { what: "Investor call", priority: "high", date: "2026-11-12", time: "11:00", done: true }),
    row(3, { what: "Plan the week", priority: "normal", date: "2026-11-15", time: "21:00", done: false }),
    // A to-do from before priority (revision 8): Work's type kept, no priority, read as Normal.
    row(4, { what: "Fix the login bug", type: "task", date: "2026-11-13" }),
    row(5, { what: "Review the pricing deck", priority: "high", date: "2026-11-15", time: "20:00" }),
    row(6, { what: "1:1 with Farid", priority: "normal", date: "2026-11-18", time: "15:30" }),
  ], null);
  assert.deepEqual(model.columns.map((c) => c.label), ["What", "Priority", "Due date", "Done"]);
  assert.deepEqual(model.rows.map((r) => r.cells[0]), ["Fix the login bug", "Review the pricing deck", "Plan the week", "1:1 with Farid", "Plan the team offsite", "Investor call"]);
  // Round 93: Normal priority has no label, nor has a to-do from before priority; Low and High read as themselves.
  assert.deepEqual(model.rows[0].cells, ["Fix the login bug", "", "13 November", ""]);
  assert.deepEqual(model.rows[1].cells, ["Review the pricing deck", "High", "15 November, 8 pm", ""]);
  assert.equal(model.rows[2].cells[1], "");
  assert.equal(model.rows[4].cells[1], "Low");
  assert.deepEqual(model.rows[3].cells.slice(2), ["18 November, 3.30 pm", ""]);
  assert.deepEqual(model.rows[4].cells, ["Plan the team offsite", "Low", "", ""]);
  assert.deepEqual(model.rows[5].cells.slice(2), ["12 November, 11 am", "Yes"]);
  assert.equal(model.rows[5].said, "Investor call, Priority High, Due date 12 November, 11 am, Done Yes");
  assert.deepEqual(tableModel(TO_DO_SPEC.collections[1].fields as readonly TableField[], todo.personal, [], null).columns.map((c) => c.label), ["What", "Priority", "Due date", "Done"]);
  // Done, a yes or no, is drawn as a tick; the others as words.
  assert.deepEqual(model.columns.map((c) => c.tick), [false, false, false, true]);
});

test("an app's lists are its layout's, in their order, and none for an app without them", () => {
  assert.deepEqual(listsOf(appConfigOf(TO_DO_SPEC)), ["work", "personal"]);
  assert.deepEqual(listsOf(appConfigOf(EXPENSES_V2)), []);
  assert.deepEqual(listsOf(null), []);
});

test("a day with no time reads alone, and so does one with a time that can't be on a clock", () => {
  assert.equal(whenCell("2026-11-16", null), "16 November");
  // A time that can't be on a clock (round 93: an older build's "06:86") leaves the day alone.
  assert.equal(whenCell("2026-11-16", "noon"), "16 November");
  assert.equal(whenCell("2026-12-06", "06:86"), "6 December");
  assert.equal(whenCell(null, "10:00"), "");
  assert.equal(shownCell({ key: "done", type: "boolean", options: {} }, false), "");
});
