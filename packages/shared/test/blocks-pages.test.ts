import assert from "node:assert/strict";
import { test } from "node:test";

import { aroundCurrent, pageOf, pageWindow, parseKey, readRange, weekOfMonth } from "../src/blocks/pages";

test("a month pager's window, keys and pages", () => {
  const w = pageWindow({ by: "month", from: -11, to: "current" }, "2026-11-15");
  assert.deepEqual(w, { first: "2025-12", current: "2026-11", last: "2026-11" });
  assert.deepEqual(aroundCurrent("month", w), ["2026-10", "2026-11"]);
  assert.deepEqual(pageOf("month", "2026-02", "2026-11-15"), { key: "2026-02", from: "2026-02-01", to: "2026-02-28", name: "February", title: "February", range: "1 – 28 February" });
  assert.equal(parseKey("month", "2026-13"), null);
});

test("a week pager's keys are Mondays", () => {
  const w = pageWindow({ by: "week", from: -2, to: 1 }, "2026-11-15");
  assert.deepEqual(w, { first: "2026-10-26", current: "2026-11-09", last: "2026-11-16" });
  assert.deepEqual(pageOf("week", "2026-11-09", "2026-11-15"), { key: "2026-11-09", from: "2026-11-09", to: "2026-11-15", name: "Week of 9 Nov", title: "November", range: "This week" });
  assert.equal(parseKey("week", "2026-11-10"), null);
  assert.equal(parseKey("week", "2026-11-09"), "2026-11-09");
});

test("a read's days: offsets, the page, to date and up to", () => {
  assert.deepEqual(readRange({ by: "calendar", preset: "week", offset: -1, toDate: true }, "2026-10-31"), { from: "2026-10-19", to: "2026-10-25" });
  assert.deepEqual(readRange({ by: "calendar", preset: "month", toDate: true }, "2026-10-31"), { from: "2026-10-01", to: "2026-11-01" });
  assert.deepEqual(readRange({ by: "calendar", preset: "today", upTo: true }, "2026-10-31"), { from: null, to: "2026-11-01" });
  const page = pageOf("month", "2026-02", "2026-10-31");
  assert.deepEqual(readRange({ by: "calendar", preset: "month", offset: "page" }, "2026-10-31", page), { from: "2026-02-01", to: "2026-03-01" });
  assert.equal(readRange(undefined, "2026-10-31"), null);
});

// To-do's week heads each week with its month and which week it is (`poc.html` v70 tdWeekLabel: this one by name, any
// other by its dates, as Calendar and Health do), and its month card each month as Expenses heads a pay month
// (tdMonthName). Sunday 15 November: this week is 9 to 15 November.
test("a week says its month and which week it is, and a month its name", () => {
  const week = (monday: string) => pageOf("week", monday, "2026-11-15");
  assert.deepEqual([week("2026-11-02"), week("2026-11-09"), week("2026-11-16")].map((p) => p.range), ["2 – 8 Nov", "This week", "16 – 22 Nov"]);
  assert.deepEqual(week("2026-11-23"), { key: "2026-11-23", from: "2026-11-23", to: "2026-11-29", name: "Week of 23 Nov", title: "November", range: "23 – 29 Nov" });
  // A week across two months is its Thursday's, and its range names both.
  assert.deepEqual([week("2026-11-30").title, week("2026-11-30").range], ["December", "30 Nov – 6 Dec"]);
  assert.deepEqual([week("2026-10-26").title, week("2026-10-26").range], ["October", "26 Oct – 1 Nov"]);
  const month = (key: string) => pageOf("month", key, "2026-11-15");
  assert.deepEqual([month("2026-10"), month("2026-11"), month("2026-12"), month("2027-01")].map((p) => p.title), ["October", "This November", "December", "January 2027"]);
  assert.equal(month("2026-11").range, "1 – 30 November");
});

test("a read's days from today: tomorrow, and the rest of this week after it", () => {
  // Sunday 15 November: tomorrow is next week's Monday, and nothing is left of this week after it.
  assert.deepEqual(readRange({ by: "calendar", preset: "today", offset: 1 }, "2026-11-15"), { from: "2026-11-16", to: "2026-11-17" });
  assert.deepEqual(readRange({ by: "calendar", preset: "week", fromToday: 2 }, "2026-11-15"), { from: "2026-11-16", to: "2026-11-16" });
  // Wednesday 11 November: Friday to Sunday.
  assert.deepEqual(readRange({ by: "calendar", preset: "week", fromToday: 2 }, "2026-11-11"), { from: "2026-11-13", to: "2026-11-16" });
  // Saturday: tomorrow is Sunday, and the week has nothing after it.
  assert.deepEqual(readRange({ by: "calendar", preset: "week", fromToday: 2 }, "2026-11-14"), { from: "2026-11-16", to: "2026-11-16" });
  // A period that starts later than today + n keeps its own start.
  assert.deepEqual(readRange({ by: "calendar", preset: "week", offset: 1, fromToday: 2 }, "2026-11-11"), { from: "2026-11-16", to: "2026-11-23" });
});

test("a week's place in its month: one dot a week, a week being its Thursday's month's", () => {
  // November 2026's weeks by their Thursdays (5, 12, 19, 26): the week of 9 November is the second of four.
  assert.deepEqual(weekOfMonth("2026-11-09"), { index: 1, count: 4, month: "November" });
  // The week of 26 October has its Thursday on 29 October: October's fifth and last week.
  assert.deepEqual(weekOfMonth("2026-10-26"), { index: 4, count: 5, month: "October" });
  // The week of 30 November reaches into December, and its Thursday is 3 December: December's first.
  assert.deepEqual(weekOfMonth("2026-11-30"), { index: 0, count: 5, month: "December" });
});
