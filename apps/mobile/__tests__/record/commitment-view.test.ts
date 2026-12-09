// What a commitment's preview says (board v127 `SHEETS["n-commit"]`, features/record/preview.ts commitmentView): its
// name and amount, then one badge, its day each month (round 97); "View info" folds when it started and ends. No tick.
import type { CommitmentRow } from "@storelah/shared/money/values";

import { commitmentView } from "@/features/record/preview";

const phone: CommitmentRow = { id: "phone", what: "Phone", amount: 5_000, day: 5, from: "2026-03-01", until: null };
const words = (row: CommitmentRow, list: readonly CommitmentRow[] = [row], currency?: string) => {
  const view = commitmentView(row, list, currency);
  return [view.title, view.amount, ...view.badges.map((b) => b.text), ...view.more.map((m) => `${m.label}: ${m.text}`)];
};

test("its name and amount, one badge with its day each month, then when it started and Ongoing under View info", () => {
  expect(words(phone)).toEqual(["Phone", "RM 50.00", "Day 5 each month", "From: Mar 2026", "Until: Ongoing"]);
  expect(commitmentView(phone, [phone])).toMatchObject({ done: null, rows: [] });
  expect(commitmentView(phone, [phone]).badges).toHaveLength(1);
});

test("the month's last day, and its own end", () => {
  const rent = { ...phone, what: "Rent", day: "last" as const, until: "2027-06-30" };
  expect(words(rent).slice(2)).toEqual(["Last day each month", "From: Mar 2026", "Until: Jun 2027"]);
});

test("ends the day before a newer row of its name starts, as Data's Commitments says", () => {
  const newer: CommitmentRow = { ...phone, id: "phone-2", amount: 6_000, from: "2026-07-01" };
  expect(words(phone, [phone, newer]).at(-1)).toBe("Until: Jun 2026");
  expect(words(newer, [phone, newer]).at(-1)).toBe("Until: Ongoing");
});

test("in its app's currency", () => {
  expect(words(phone, [phone], "SGD")[1]).toBe("S$50.00");
});
