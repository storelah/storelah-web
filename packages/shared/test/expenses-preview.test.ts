// The published Expenses' template page draws Aina's month: its Spending rows are hers, with the prototype's categories
// (poc.html SEED and PAST), and add up to the same days the engine reads.
import assert from "node:assert/strict";
import { test } from "node:test";

import { aina, AINA_ADDED, AINA_SPENDING, TODAY } from "../src/templates/expenses-sample";
import { EXPENSES_V2 } from "../src/templates/expenses";
import { previewTables } from "../src/templates/preview-data";
import { previewRecords } from "../src/templates/preview-overview";

const spec = { ...EXPENSES_V2, preview: { today: TODAY, facts: aina(), records: { expenses: AINA_SPENDING }, added: { expenses: AINA_ADDED } } };
const entries = previewTables(spec, previewRecords(spec, TODAY), TODAY).get("expenses")!.entries;
const spending = entries.map((e) => e.data);
const byCategory = (from: string, to: string) => {
  const sums: Record<string, number> = {};
  for (const r of spending) {
    if (String(r.date) < from || String(r.date) > to) continue;
    sums[String(r.category)] = Math.round(((sums[String(r.category)] ?? 0) + Number(r.amount)) * 100) / 100;
  }
  return sums;
};

// Board v127 (round 97): the three Groceries spends are Groceries (RM 70, out of Food) and Watsons is Personal care (RM 30,
// out of Shopping); still RM 806 in all.
test("November's ring is Food 342, Transport 182, Shopping 120, Groceries 70, Fun 62, Personal care 30: RM 806", () => {
  const nov = byCategory("2026-10-25", "2026-11-24");
  assert.deepEqual(nov, { food: 342, transport: 182, shopping: 120, groceries: 70, fun: 62, personal_care: 30 });
  assert.equal(Object.values(nov).reduce((a, b) => a + b, 0), 806);
});

test("each row was added when the board's seed says: today's Chicken rice at 9:16, Teh tarik at 8:10, a past month's at midday", () => {
  assert.equal(AINA_ADDED.length, AINA_SPENDING.length);
  const addedAt = (item: string, date: string) => entries.find((e) => e.data.item === item && e.data.date === date)?.created;
  assert.equal(addedAt("Chicken rice", "2026-11-15"), Date.parse("2026-11-15T09:16:00+08:00"));
  assert.equal(addedAt("Teh tarik", "2026-11-15"), Date.parse("2026-11-15T08:10:00+08:00"));
  assert.equal(addedAt("Nasi kandar", "2026-10-25"), Date.parse("2026-10-25T12:52:00+08:00"));
  assert.equal(entries[0].created, Date.parse(`${spending[0].date}T12:00:00+08:00`));
});

test("a past month's rows keep its categories (board v127 PAST)", () => {
  assert.deepEqual(byCategory("2026-06-25", "2026-07-24"), { food: 430, transport: 220, shopping: 195, fun: 110, groceries: 90, personal_care: 35, health: 40 });
  assert.deepEqual(byCategory("2026-09-25", "2026-10-24"), { food: 470, transport: 240, shopping: 180, fun: 90, groceries: 90, personal_care: 30, health: 50 });
});

test("the Entries are Aina's rows, as many as the engine's, day by day the same", () => {
  const facts = aina();
  assert.equal(spending.length, facts.spending.length);
  const days = (rows: { date: string; sen: number }[]) => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(r.date, (m.get(r.date) ?? 0) + r.sen);
    return m;
  };
  assert.deepEqual(
    days(spending.map((r) => ({ date: String(r.date), sen: Math.round(Number(r.amount) * 100) }))),
    days(facts.spending.map((r) => ({ date: r.date, sen: r.amount ?? 0 }))),
  );
  assert.ok(spending.some((r) => r.item === "Shopee shoes"));
});

test("a template without its own rows keeps the made-up ones", () => {
  const plain = { ...EXPENSES_V2, preview: { today: TODAY, facts: aina() } };
  assert.ok(previewRecords(plain, TODAY).expenses.length > 0);
});
