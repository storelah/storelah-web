import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { DayBucket } from "../src/records/component-data";
import { periodRange } from "../src/records/shape";
import type { WidgetConfig } from "../src/registry/types/widget";
import type { ItemRow, WidgetData } from "../src/widgets/data";
import * as D from "../src/widgets/derive";

// A Wednesday.
const TODAY = "2026-10-21";
const NOW = `${TODAY}T09:41`;
const b = (day: string, count: number, value = count): DayBucket => ({ day, count, value });
const item = (id: string, due: string | null, opts: Partial<ItemRow> = {}): ItemRow => ({
  id,
  title: id,
  due,
  time: null,
  done: false,
  doneAt: null,
  ...opts,
});

describe("trendOf", () => {
  test("hidden without a previous figure, with a previous 0, or with no change", () => {
    assert.equal(D.trendOf(10, null), null);
    assert.equal(D.trendOf(10, undefined), null);
    assert.equal(D.trendOf(10, 0), null);
    assert.equal(D.trendOf(10, 10), null);
  });
  test("worded like compareChip, toned by goodDirection", () => {
    assert.deepEqual(D.trendOf(112, 100), { direction: "up", pct: "12%", tone: "ok" });
    assert.deepEqual(D.trendOf(112, 100, "down"), { direction: "up", pct: "12%", tone: "bad" });
    assert.deepEqual(D.trendOf(90, 100, "down"), { direction: "down", pct: "10%", tone: "ok" });
    assert.deepEqual(D.trendOf(95.5, 100), { direction: "down", pct: "4.5%", tone: "bad" });
    assert.equal(D.trendOf(2000, 1)!.pct, ">999%");
  });
});

describe("months, budget and daily limit", () => {
  test("daysInMonth for 28, 29, 30 and 31-day months", () => {
    assert.equal(D.daysInMonth("2026-02-10"), 28);
    assert.equal(D.daysInMonth("2028-02-10"), 29);
    assert.equal(D.daysInMonth("2026-09-30"), 30);
    assert.equal(D.daysInMonth("2026-10-21"), 31);
  });
  test("dailyLimit spreads the month's budget over its days", () => {
    assert.equal(D.dailyLimit(3000, "2026-10-21"), 96.77);
    assert.equal(D.dailyLimit(3000, "2026-09-01"), 100);
    assert.equal(D.dailyLimit(2800, "2026-02-14"), 100);
  });
  test("daysLeft on 21 Oct over October (a half-open DayRange, to = 1 Nov) is 10: 22..31 Oct", () => {
    assert.equal(D.daysLeft("2026-10-21", { from: "2026-10-01", to: "2026-11-01" }), 10);
    assert.deepEqual(periodRange("month", 0, "2026-10-21"), { from: "2026-10-01", to: "2026-11-01" });
  });
  test("daysLeft counts the days after today in the range", () => {
    const oct = periodRange("month", 0, TODAY)!;
    assert.equal(D.daysLeft(TODAY, oct), 10);
    assert.equal(D.daysLeft("2026-10-31", oct), 0);
    assert.equal(D.daysLeft("2026-11-05", oct), 0);
    assert.equal(D.daysLeft("2026-10-01", oct), 30);
  });
  test("budgetProgress: share, what is left, over", () => {
    assert.deepEqual(D.budgetProgress(1284, 3000), { ratio: 0.428, pct: 43, left: 1716, over: false, overBy: 0 });
    assert.deepEqual(D.budgetProgress(3000, 3000), { ratio: 1, pct: 100, left: 0, over: false, overBy: 0 });
    assert.deepEqual(D.budgetProgress(3300, 3000), { ratio: 1, pct: 110, left: 0, over: true, overBy: 300 });
    assert.deepEqual(D.budgetProgress(3500, 3000).overBy, 500);
  });

  test("openBeyond: more open in the table than the read holds, a tick not read back yet counting on neither side", () => {
    const rows = (n: number, done = 0) => Array.from({ length: n }, (_, i) => item(`o${i}`, null, { done: i < done }));
    assert.equal(D.openBeyond({ kind: "open_items", items: rows(50), total: 73 }), true);
    assert.equal(D.openBeyond({ kind: "open_items", items: rows(5), total: 5 }), false);
    // Ticked here, the server's total not read again yet: nothing past the read.
    assert.equal(D.openBeyond({ kind: "open_items", items: rows(5, 1), total: 5 }), false);
    assert.equal(D.openBeyond({ kind: "item_board", items: rows(8, 3), total: 5 }), false);
    assert.equal(D.openBeyond({ kind: "item_board", items: rows(8, 3), total: 9 }), true);
    // A board: 5 open, 3 done, the server's open total 5. One open row ticked done here (not read back): the server
    // still counts it, and so does the read's side.
    const board = rows(8, 3);
    const tick = board.map((r, i) => (i === 7 ? { ...r, done: true, ticked: true } : r));
    assert.equal(D.openBeyond({ kind: "item_board", items: tick, total: 5 }), false);
    // A done row opened again here: the server still counts it done, and so does the read's side.
    const untick = board.map((r, i) => (i === 0 ? { ...r, done: false, ticked: true } : r));
    assert.equal(D.openBeyond({ kind: "item_board", items: untick, total: 5 }), false);
    assert.equal(D.openBeyond({ kind: "item_board", items: tick, total: 6 }), true);
  });
  test("withItem: a done change marks the row ticked, a second one takes the mark off; other rows and kinds untouched", () => {
    const data: WidgetData = { kind: "item_board", items: [item("a", null), item("b", null)], total: 2, any: true };
    const once = D.withItem(data, "a", { done: true, doneAt: "2026-10-21T10:00:00+08:00" });
    assert.ok(once.kind === "item_board");
    assert.deepEqual([once.items[0].done, once.items[0].ticked, once.items[1].ticked], [true, true, undefined]);
    const twice = D.withItem(once, "a", { done: false, doneAt: null });
    assert.ok(twice.kind === "item_board");
    assert.deepEqual([twice.items[0].done, twice.items[0].ticked], [false, false]);
    assert.equal(D.withItem(data, "zz", { done: true }), data);
    const entries: WidgetData = { kind: "entries", rows: [], total: 0 };
    assert.equal(D.withItem(entries, "a", { done: true }), entries);
  });
  test("itemState and restoreItem put one to-do back exactly, other rows' changes kept", () => {
    const data: WidgetData = { kind: "item_board", items: [item("x", null), item("y", null)], total: 2, any: true };
    const before = D.itemState(data, "x")!;
    const both = D.withItem(D.withItem(data, "x", { done: true, doneAt: "t1" }), "y", { done: true, doneAt: "t2" });
    const back = D.restoreItem(both, "x", before);
    assert.ok(back.kind === "item_board");
    assert.deepEqual([back.items[0].done, back.items[0].doneAt, back.items[0].ticked], [false, null, undefined]);
    assert.deepEqual([back.items[1].done, back.items[1].ticked], [true, true]);
    assert.equal(D.itemState(data, "zz"), undefined);
    assert.equal(D.restoreItem(data, "zz", before), data);
  });
  test("openLeft: the server's open total past its row cap, less ticks not read back yet", () => {
    const open = Array.from({ length: 50 }, (_, i) => ({
      id: `o${i}`,
      title: "t",
      due: null,
      time: null,
      done: false,
      doneAt: null,
    }));
    assert.equal(D.openLeft({ kind: "open_items", items: open, total: 73 }), 73);
    const ticked = open.map((o, i) => (i < 2 ? { ...o, done: true } : o));
    assert.equal(D.openLeft({ kind: "open_items", items: ticked, total: 73 }), 71);
    assert.equal(D.openLeft({ kind: "item_board", items: ticked.slice(0, 5), total: 73 }), 3);
    assert.deepEqual(D.budgetProgress(0, 3000), { ratio: 0, pct: 0, left: 3000, over: false, overBy: 0 });
  });
});

describe("days and bars", () => {
  test("lastDays: n days to today, oldest first, 0 for empty days", () => {
    const days = D.lastDays(
      TODAY,
      7,
      [b("2026-10-21", 2, 23.5), b("2026-10-15", 1, 9), b("2026-10-14", 5, 50)],
      "value",
    );
    assert.deepEqual(
      days.map((d) => d.day),
      ["2026-10-15", "2026-10-16", "2026-10-17", "2026-10-18", "2026-10-19", "2026-10-20", "2026-10-21"],
    );
    assert.deepEqual(
      days.map((d) => d.value),
      [9, 0, 0, 0, 0, 0, 23.5],
    );
    assert.deepEqual(
      days.map((d) => d.today),
      [false, false, false, false, false, false, true],
    );
    assert.equal(D.lastDays(TODAY, 7, [b("2026-10-21", 2, 23.5)], "count")[6].value, 2);
  });
  test("barTones over_limit: stub for 0, bad above the limit, ink at or under it", () => {
    assert.deepEqual(D.barTones([0, 50, 96.77, 120], { kind: "over_limit", limit: 96.77 }), [
      "stub",
      "ink",
      "ink",
      "bad",
    ]);
    // BarChart's highlight "none": every bar ink, a 0 still a stub.
    assert.deepEqual(D.barTones([0, 5, 1e9], { kind: "over_limit", limit: Infinity }), ["stub", "ink", "ink"]);
  });
  test("barTones timeline: past muted, today ink, future stub, a 0 stub", () => {
    assert.deepEqual(D.barTones([2, 0, 3, 1, 0, 0, 0], { kind: "timeline", todayIndex: 2 }), [
      "muted",
      "stub",
      "ink",
      "stub",
      "stub",
      "stub",
      "stub",
    ]);
    assert.deepEqual(D.barTones([1, 0], { kind: "timeline", todayIndex: 1 }), ["muted", "stub"]);
  });
  test("weekDays: Monday to Sunday, past / today / future, initials", () => {
    const days = D.weekDays(TODAY, [b("2026-10-19", 1), b("2026-10-21", 2), b("2026-10-26", 9)], "count");
    assert.deepEqual(
      days.map((d) => d.day),
      ["2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23", "2026-10-24", "2026-10-25"],
    );
    assert.deepEqual(
      days.map((d) => d.label),
      ["M", "T", "W", "T", "F", "S", "S"],
    );
    assert.deepEqual(
      days.map((d) => d.when),
      ["past", "past", "today", "future", "future", "future", "future"],
    );
    assert.deepEqual(
      days.map((d) => d.value),
      [1, 0, 2, 0, 0, 0, 0],
    );
    assert.equal(D.weekTotal(days), 3);
    assert.equal(D.weekDaysDone(TODAY, [b("2026-10-20", 2), b(TODAY, 1), b("2026-10-12", 3)]), 2);
  });
  test("weekDays on a Sunday and a Monday", () => {
    assert.equal(D.weekDays("2026-10-25", [], "count")[6].when, "today");
    assert.equal(D.weekDays("2026-10-19", [], "count")[0].when, "today");
    assert.equal(D.weekDays("2026-10-19", [], "count")[0].day, "2026-10-19");
  });
  test("weekly done counts by value", () => {
    assert.equal(D.weekTotal(D.weekDays(TODAY, [b("2026-10-20", 2, 30.5), b("2026-10-21", 1, 45)], "value")), 75.5);
  });
});

describe("streaks", () => {
  test("streakLabel from the minimum on", () => {
    assert.equal(D.streakLabel(4), "4-day streak");
    assert.equal(D.streakLabel(2), "2-day streak");
    assert.equal(D.streakLabel(1), null);
    assert.equal(D.streakLabel(0), null);
    assert.equal(D.streakLabel(2, 3), null);
    assert.equal(D.streakLabel(1, 1), "1-day streak");
  });
});

describe("groupShare", () => {
  test("top groups by value, share of the whole total, ratio against the largest", () => {
    const rows = D.groupShare([
      { label: "Bills", value: 280 },
      { label: "Food", value: 512 },
      { label: "Shopping", value: 188 },
      { label: "Transport", value: 304 },
    ]);
    assert.deepEqual(
      rows.map((r) => [r.label, r.share]),
      [
        ["Food", "40%"],
        ["Transport", "24%"],
        ["Bills", "22%"],
        ["Shopping", "15%"],
      ],
    );
    assert.equal(rows[0].ratio, 1);
    assert.equal(rows[3].ratio, 188 / 512);
  });
  test("past `top`, the rest are left out but still count toward the shares; zeros are dropped", () => {
    const rows = D.groupShare(
      [
        { label: "a", value: 50 },
        { label: "b", value: 25 },
        { label: "c", value: 25 },
        { label: "d", value: 0 },
      ],
      2,
    );
    assert.deepEqual(
      rows.map((r) => [r.label, r.share]),
      [
        ["a", "50%"],
        ["b", "25%"],
      ],
    );
    assert.deepEqual(D.groupShare([]), []);
  });
});

describe("to-dos", () => {
  const items = [
    item("later", "2026-10-30"),
    item("today-9", TODAY, { time: "09:00" }),
    item("undated", null),
    item("yesterday", "2026-10-20"),
    item("today", TODAY),
    item("tomorrow", "2026-10-22", { time: "10:30" }),
    item("done-old", "2026-10-10", { done: true, doneAt: "2026-10-19T08:00:00Z" }),
    item("done-new", "2026-10-21", { done: true, doneAt: "2026-10-21T01:00:00Z" }),
    item("week-ago", "2026-10-14"),
  ];
  test("openItems: open count, overdue count, overdue first then soonest, undated last", () => {
    const r = D.openItems(items, TODAY);
    assert.equal(r.left, 7);
    assert.equal(r.overdue, 2);
    assert.deepEqual(
      r.next.map((i) => i.id),
      ["week-ago", "yesterday", "today-9", "today", "tomorrow", "later", "undated"],
    );
  });
  test("boardSections per segment, empty sections left out", () => {
    const sec = (s: "today" | "upcoming" | "done") =>
      D.boardSections(items, s, TODAY).map((x) => [x.key, x.count, x.items.map((i) => i.id)]);
    assert.deepEqual(sec("today"), [
      ["overdue", 2, ["week-ago", "yesterday"]],
      ["today", 2, ["today-9", "today"]],
    ]);
    assert.deepEqual(sec("upcoming"), [
      ["tomorrow", 1, ["tomorrow"]],
      ["later", 2, ["later", "undated"]],
    ]);
    assert.deepEqual(sec("done"), [["done", 2, ["done-new", "done-old"]]]);
    assert.deepEqual(D.boardSections([item("x", "2026-10-30")], "today", TODAY), []);
  });
  test("boardSections' done list is latest first by the instant, whatever the offset, unreadable times last", () => {
    const done = [
      // 09:30 in KL is 01:30Z: later than 01:00Z, earlier than 02:00Z, though the strings sort the other way.
      item("kl-0930", null, { done: true, doneAt: "2026-10-21T09:30:00+08:00" }),
      item("z-0100", null, { done: true, doneAt: "2026-10-21T01:00:00Z" }),
      item("z-0200", null, { done: true, doneAt: "2026-10-21T02:00:00.000Z" }),
      item("none", null, { done: true, doneAt: null }),
      item("garbled", null, { done: true, doneAt: "yesterday-ish" }),
    ];
    const ids = D.boardSections(done, "done", TODAY)[0].items.map((i) => i.id);
    assert.deepEqual(ids.slice(0, 3), ["z-0200", "kl-0930", "z-0100"]);
    assert.deepEqual(ids.slice(3).sort(), ["garbled", "none"]);
  });
  test("dueText", () => {
    assert.deepEqual(D.dueText(NOW, { date: "2026-10-20" }), { label: "Yesterday", tone: "bad" });
    assert.deepEqual(D.dueText(NOW, { date: "2026-10-13" }), { label: "Tue 13 Oct", tone: "bad" });
    assert.deepEqual(D.dueText(NOW, { date: TODAY, time: "09:00" }), { label: "9:00", tone: "neutral" });
    assert.deepEqual(D.dueText(NOW, { date: TODAY, time: "14:00" }), { label: "14:00", tone: "neutral" });
    assert.deepEqual(D.dueText(NOW, { date: TODAY }), { label: "Today", tone: "neutral" });
    assert.deepEqual(D.dueText(NOW, { date: "2026-10-22", time: "10:30" }), { label: "Tomorrow", tone: "neutral" });
    assert.deepEqual(D.dueText(NOW, { date: "2026-10-27" }), { label: "Tue 27 Oct", tone: "neutral" });
    assert.deepEqual(D.dueText(NOW, { date: "2027-01-04" }), { label: "Mon 4 Jan 2027", tone: "neutral" });
    assert.equal(D.dueText(NOW, { date: "" }), null);
  });
  test("dueBand", () => {
    assert.deepEqual(D.dueBand(NOW, { date: "2026-10-20" }), { label: "1d ago", tone: "bad" });
    assert.deepEqual(D.dueBand(NOW, { date: "2026-10-14" }), { label: "7d ago", tone: "bad" });
    assert.deepEqual(D.dueBand(NOW, { date: TODAY, time: "08:00" }), { label: "Today", tone: "warn" });
    assert.deepEqual(D.dueBand(NOW, { date: "2026-10-22" }), { label: "Tomorrow", tone: "neutral" });
    assert.deepEqual(D.dueBand(NOW, { date: "2026-10-26" }), { label: "Mon 26 Oct", tone: "neutral" });
    assert.equal(D.dueBand(NOW, { date: "" }), null);
  });
});

describe("heatmap", () => {
  test("heatWeeks: Monday on top, current week last, future days marked", () => {
    const { columns } = D.heatWeeks(TODAY, 12, [b("2026-10-20", 1, 45), b("2026-07-27", 1, 99)]);
    assert.equal(columns.length, 12);
    assert.ok(columns.every((c) => c.length === 7));
    assert.equal(columns[0][0].day, "2026-08-03");
    assert.equal(columns[11][0].day, "2026-10-19");
    assert.equal(columns[11][1].value, 45);
    assert.deepEqual(
      columns[11].map((d) => d.future),
      [false, false, false, true, true, true, true],
    );
    assert.ok(columns.flat().every((d) => d.day !== "2026-07-27"));
  });
  test("heatWeeks month labels: where a column's Monday enters a month; a cramped first label dropped", () => {
    assert.deepEqual(D.heatWeeks(TODAY, 12, []).months, [
      { col: 0, label: "Aug" },
      { col: 5, label: "Sep" },
      { col: 9, label: "Oct" },
    ]);
    const six = D.heatWeeks(TODAY, 26, []);
    assert.equal(six.columns[0][0].day, "2026-04-27");
    assert.deepEqual(
      six.months.map((m) => m.label),
      ["May", "Jun", "Jul", "Aug", "Sep", "Oct"],
    );
    assert.equal(six.months[0].col, 1);
  });
  test("heatColumnsFor", () => {
    assert.equal(D.heatColumnsFor(329, 11, 2), 25);
    assert.equal(D.heatColumnsFor(13, 11, 2), 1);
    assert.equal(D.heatColumnsFor(0, 11, 2), 1);
    assert.equal(D.heatColumnsFor(24, 11, 2), 2);
  });
  test("heatLevels: 0 for none, then heat-scale's steps spread over 3 shades", () => {
    // Steps 0.01, 45, 60, 90 (quartiles): four levels over three shades, the busiest the darkest.
    const level = D.heatLevels([30, 45, 60, 90, 0]);
    assert.deepEqual([0, 30, 45, 60, 90, 500].map(level), [0, 1, 2, 2, 3, 3]);
    // Most days at the lowest value no longer collapse into one shade: steps 0.01, 30, 90.
    assert.deepEqual([30, 30, 30, 90].map(D.heatLevels([30, 30, 30, 90])), [2, 2, 2, 3]);
    // And the top shade is used.
    assert.deepEqual([10, 90, 90].map(D.heatLevels([10, 90, 90])), [2, 3, 3]);
    // Days sharing one value share the darkest shade, as the web's heatmap draws them.
    assert.deepEqual([5, 5, 5].map(D.heatLevels([5, 5, 5])), [3, 3, 3]);
    // Small counts: one step per count (1, 2, 3, 4+), spread over three shades.
    assert.deepEqual([1, 2, 3, 4, 7].map(D.heatLevels([1, 1, 2, 3, 4], 3, true)), [1, 2, 2, 3, 3]);
  });
  test("activeDays counts the days with anything, an entry without minutes included", () => {
    const cell = (value: number, count: number) => ({ value, count });
    assert.equal(D.activeDays([cell(0, 0), cell(30, 1), cell(0, 0), cell(5, 1)]), 2);
    assert.equal(D.activeDays([cell(0, 1), cell(0, 2)]), 2);
    assert.equal(D.activeDays([]), 0);
  });
  test("heatCellLevels: workouts without minutes get the lowest shade; bigger days keep the higher ones", () => {
    // Two workouts this week logged without a duration ("did leg day"): summed 0, but there.
    const blank = D.heatWeeks(TODAY, 2, [b("2026-10-19", 1, 0), b("2026-10-20", 2, 0)]).columns;
    const levels = D.heatCellLevels(blank);
    assert.deepEqual(levels[1], [1, 1, 0, -1, -1, -1, -1]);
    assert.equal(D.activeDays(blank.flat()), 2);
    // A mix: the blank day is the palest, the longer days darker.
    const mix = D.heatWeeks(TODAY, 2, [
      b("2026-10-12", 1, 0),
      b("2026-10-13", 1, 30),
      b("2026-10-14", 1, 30),
      b("2026-10-19", 1, 90),
    ]).columns;
    const ml = D.heatCellLevels(mix);
    assert.deepEqual([ml[0][0], ml[0][1], ml[0][2], ml[1][0]], [1, 2, 2, 3]);
    assert.equal(D.activeDays(mix.flat()), 4);
  });
  test("widgetIsEmpty: a heatmap with entries but no minutes is not empty; given today, only its own weeks count", () => {
    const heat = {
      collection: "workouts",
      kind: "heatmap",
      aggregate: "sum",
      field: "duration",
      page: { weeks: 12 },
    } as WidgetConfig;
    assert.equal(D.widgetIsEmpty(heat, { kind: "heatmap", days: [b("2026-10-20", 1, 0)] }, TODAY), false);
    // Only a day long before the card's 12 weeks: nothing in them.
    assert.equal(D.widgetIsEmpty(heat, { kind: "heatmap", days: [b("2026-03-02", 1, 50)] }, TODAY), true);
    assert.equal(D.widgetIsEmpty(heat, { kind: "heatmap", days: [b("2026-03-02", 1, 50)] }), false);
  });
  test("windowTrendTotals: the window and the same span before it", () => {
    // 2 weeks to Wed 21 Oct: Mon 12 Oct .. 21 Oct (10 days); before: 2 .. 11 Oct.
    const buckets = [
      b("2026-10-12", 1, 30),
      b("2026-10-21", 1, 40),
      b("2026-10-11", 1, 50),
      b("2026-10-02", 1, 20),
      b("2026-10-01", 1, 99),
    ];
    assert.deepEqual(D.windowTrendTotals(buckets, TODAY, 2), { current: 70, previous: 70 });
    assert.deepEqual(D.windowTrendTotals([b("2026-10-20", 1, 10)], TODAY, 2), { current: 10, previous: null });
  });
});

describe("personalBests", () => {
  const rows = [
    { group: "Squat", value: 100, day: "2026-09-10" },
    { group: "Bench press", value: 80, day: "2026-10-19" },
    { group: "Bench press", value: 80, day: "2026-10-05" },
    { group: "Bench press", value: 75, day: "2026-10-20" },
    { group: "Deadlift", value: 120, day: "2026-10-12" },
    { group: "Curl", value: 20, day: "2026-10-21" },
  ];
  test("the max per group, ties to the earliest day, highest first", () => {
    const bests = D.personalBests(rows, { today: TODAY });
    assert.deepEqual(
      bests.map((r) => [r.group, r.value, r.day]),
      [
        ["Deadlift", 120, "2026-10-12"],
        ["Squat", 100, "2026-09-10"],
        ["Bench press", 80, "2026-10-05"],
        ["Curl", 20, "2026-10-21"],
      ],
    );
  });
  test("recent within recentDays (today included), limit", () => {
    const bests = D.personalBests(rows, { today: TODAY, limit: 3, recentDays: 30 });
    assert.equal(bests.length, 3);
    assert.deepEqual(
      bests.map((r) => r.recent),
      [true, false, true],
    );
    assert.deepEqual(D.personalBests([{ group: "x", value: 1, day: "2026-09-22" }], { today: TODAY })[0].recent, true);
    assert.deepEqual(D.personalBests([{ group: "x", value: 1, day: "2026-09-21" }], { today: TODAY })[0].recent, false);
    assert.deepEqual(D.personalBests([], { today: TODAY }), []);
  });
});

test("entryGroups: Today, Yesterday, then the date, newest first", () => {
  const rows = [
    { id: 1, day: "2026-10-21" },
    { id: 2, day: "2026-10-19" },
    { id: 3, day: "2026-10-21T08:10:00" },
    { id: 4, day: "2026-10-20" },
    { id: 5, day: "2025-12-30" },
  ];
  const groups = D.entryGroups(rows, (r) => r.day, TODAY);
  assert.deepEqual(
    groups.map((g) => [g.label, g.rows.map((r) => r.id)]),
    [
      ["Today", [1, 3]],
      ["Yesterday", [4]],
      ["19 Oct", [2]],
      ["30 Dec 2025", [5]],
    ],
  );
  assert.deepEqual(
    D.entryGroups([], (r: { day: string }) => r.day, TODAY),
    [],
  );
});

test("expandTitle", () => {
  assert.equal(D.expandTitle("{month}", TODAY), "October");
  assert.equal(D.expandTitle("Spent in {month}", "2026-01-03"), "Spent in January");
  assert.equal(D.expandTitle("Last 7 days", TODAY), "Last 7 days");
});

describe("widgetHeadline and widgetIsEmpty", () => {
  const range = periodRange("month", 0, TODAY)!;
  const cfg = (c: Partial<WidgetConfig>): WidgetConfig => ({ collection: "x", kind: "total", ...c }) as WidgetConfig;
  const cases: {
    cfg: WidgetConfig;
    full: WidgetData;
    empty: WidgetData;
    headline: ReturnType<typeof D.widgetHeadline>;
  }[] = [
    {
      cfg: cfg({ kind: "total", aggregate: "sum", field: "amount", period: "month", limit: 3000 }),
      full: { kind: "total", value: 1284, previous: 1100, range, count: 40 },
      empty: { kind: "total", value: 0, previous: null, range, count: 0 },
      headline: { value: 1284, caption: "of 3,000 · 10 days left" },
    },
    {
      cfg: cfg({ kind: "daily_bars", aggregate: "sum", field: "amount", days: 7, limit: 3000 }),
      full: { kind: "daily_bars", days: [b(TODAY, 2, 23.5)] },
      empty: { kind: "daily_bars", days: [] },
      headline: { value: 23.5, caption: "96.77/day" },
    },
    {
      cfg: cfg({ kind: "group_share", groupBy: "category", aggregate: "sum", field: "amount" }),
      full: { kind: "group_share", groups: [{ label: "Food", value: 10 }], total: 10 },
      empty: { kind: "group_share", groups: [], total: 0 },
      headline: { value: 10 },
    },
    {
      cfg: cfg({ kind: "entries", titleField: "item" }),
      full: { kind: "entries", rows: [{ id: "1", seq: 1, data: {}, source: "voice" }], total: 1 },
      empty: { kind: "entries", rows: [], total: 0 },
      headline: { value: null },
    },
    {
      cfg: cfg({ kind: "open_items", titleField: "t", dueField: "d", doneField: "x" }),
      full: {
        kind: "open_items",
        items: [item("a", "2026-10-20"), item("b", TODAY), item("c", null, { done: true })],
        total: 3,
        any: true,
      },
      empty: { kind: "open_items", items: [item("c", null, { done: true })], total: 1, any: true },
      headline: { value: 2, caption: "1 overdue" },
    },
    {
      cfg: cfg({ kind: "item_board", titleField: "t", dueField: "d", doneField: "x" }),
      full: { kind: "item_board", items: [item("c", null, { done: true })], total: 1, any: true },
      empty: { kind: "item_board", items: [], total: 0, any: false },
      headline: { value: 0 },
    },
    {
      cfg: cfg({ kind: "week_bars", aggregate: "count" }),
      full: { kind: "week_bars", days: [b("2026-10-19", 2), b(TODAY, 1), b("2026-10-12", 5)], previous: 4 },
      empty: { kind: "week_bars", days: [], previous: 4 },
      headline: { value: 3 },
    },
    {
      cfg: cfg({ kind: "week_days", aggregate: "count", goal: 4 }),
      full: {
        kind: "week_days",
        // Two workouts on the 20th count as one day trained, as its circle does.
        days: [b("2026-10-19", 1), b("2026-10-20", 2), b(TODAY, 1)],
        streak: { current: 3, best: 3, lastDay: TODAY },
      },
      empty: { kind: "week_days", days: [], streak: { current: 0, best: 0, lastDay: null } },
      headline: { value: 3, caption: "of 4" },
    },
    {
      cfg: cfg({ kind: "heatmap", aggregate: "sum", field: "duration" }),
      // 12 weeks (the page's default): 1 Jun is long before them.
      full: { kind: "heatmap", days: [b("2026-10-19", 1, 45), b("2026-06-01", 1, 30)] },
      empty: { kind: "heatmap", days: [] },
      headline: { value: 45 },
    },
    {
      cfg: cfg({ kind: "top_values", groupBy: "exercise", aggregate: "max", field: "weight" }),
      full: { kind: "top_values", tops: [{ group: "Squat", value: 100, day: TODAY }] },
      empty: { kind: "top_values", tops: [] },
      headline: { value: null },
    },
  ];
  for (const c of cases) {
    test(c.cfg.kind, () => {
      assert.deepEqual(D.widgetHeadline(c.cfg, c.full, TODAY), c.headline);
      assert.equal(D.widgetIsEmpty(c.cfg, c.full), false);
      assert.equal(D.widgetIsEmpty(c.cfg, c.empty), true);
    });
  }
  test("a total without a limit has no caption; a week_days with entries before this week is not empty", () => {
    assert.deepEqual(
      D.widgetHeadline(
        cfg({ kind: "total", aggregate: "count" }),
        { kind: "total", value: 3, previous: null, range, count: 3 },
        TODAY,
      ),
      { value: 3 },
    );
    assert.equal(
      D.widgetIsEmpty(cfg({ kind: "week_days", aggregate: "count" }), {
        kind: "week_days",
        days: [],
        streak: { current: 0, best: 2, lastDay: "2026-10-01" },
      }),
      false,
    );
  });
});

describe("openItemsFromRows", () => {
  const cfg = { titleField: "title", dueField: "due", doneField: "done", doneAtField: "done_at" };
  const row = (id: string, data: Record<string, unknown>) => ({ id, seq: 1, source: "form", data });
  test("a table's rows as open items: due day and time in the app's zone, done and listed ones left out", () => {
    const rows = [
      row("a", { title: "Call the bank", due: "2026-10-21T02:00:00Z", done: false }),
      row("b", { title: "Book dentist", due: "2026-10-22T09:30:00+08:00" }),
      row("c", { title: "Undated", due: null, done: "true" }),
      row("d", { title: "Done", due: "2026-10-20T01:00:00Z", done: true }),
      row("e", { title: "Listed", due: "2026-10-20T01:00:00Z", done: false }),
    ];
    assert.deepEqual(D.openItemsFromRows(rows, cfg, "datetime", new Set(["e"])), [
      { id: "a", title: "Call the bank", due: "2026-10-21", time: "10:00", done: false, doneAt: null },
      { id: "b", title: "Book dentist", due: "2026-10-22", time: "09:30", done: false, doneAt: null },
      { id: "c", title: "Undated", due: null, time: null, done: false, doneAt: null },
    ]);
  });
  test("a date field keeps its day and has no time", () => {
    assert.deepEqual(D.openItemsFromRows([row("a", { title: "x", due: "2026-10-23" })], cfg, "date"), [
      { id: "a", title: "x", due: "2026-10-23", time: null, done: false, doneAt: null },
    ]);
  });
});

describe("widgetHeadline: a heatmap sums the weeks it is titled by", () => {
  const days = [
    b("2026-10-21", 1, 50),
    b("2026-10-20", 1, 30),
    b("2026-08-03", 1, 60),
    b("2026-08-02", 1, 7),
    b("2026-03-02", 1, 500),
  ];
  const heat = (page?: WidgetConfig["page"], home?: WidgetConfig["home"]): WidgetConfig =>
    ({ collection: "workouts", kind: "heatmap", aggregate: "sum", field: "duration", page, home }) as WidgetConfig;
  test("the page's 12 weeks from Thu 22 Oct: Monday 3 Aug to today, as the phone draws them, not the 52 the data holds", () => {
    // 50 + 30 + 60; Sunday 2 Aug is the week before the first column, 2 Mar long before.
    assert.deepEqual(
      D.widgetHeadline(heat({ title: "Last 12 weeks", weeks: 12 }), { kind: "heatmap", days }, "2026-10-22"),
      { value: 140 },
    );
  });
  test("the page's weeks, else Home's, else 12", () => {
    assert.equal(D.heatmapWeeks(heat({ weeks: 8 }, { order: 2, weeks: 26 })), 8);
    assert.equal(D.heatmapWeeks(heat(false, { order: 2, weeks: 26 })), 26);
    assert.equal(D.heatmapWeeks(heat()), 12);
    // 26 weeks reach back to Monday 27 Apr: 2 Mar stays out, 2 Aug comes in.
    assert.deepEqual(D.widgetHeadline(heat(false, { order: 2, weeks: 26 }), { kind: "heatmap", days }, "2026-10-22"), {
      value: 147,
    });
  });
});

test("emptyText: a to-do list with to-dos but none open is all done; anything else has nothing yet", () => {
  assert.equal(D.emptyText({ kind: "open_items", items: [], total: 0, any: true }), "All done");
  assert.equal(
    D.emptyText({ kind: "item_board", items: [item("d", null, { done: true })], total: 0, any: true }),
    "All done",
  );
  assert.equal(D.emptyText({ kind: "open_items", items: [], total: 0, any: false }), "Nothing yet");
  assert.equal(D.emptyText({ kind: "entries", rows: [], total: 0 }), "Nothing yet");
});

test("boardEmptyText: Today and Upcoming all done once the table has to-dos, Done nothing yet", () => {
  const done = { kind: "item_board" as const, items: [item("d", null, { done: true })], total: 0, any: true };
  const none = { kind: "item_board" as const, items: [], total: 0, any: false };
  assert.equal(D.boardEmptyText(done, "today"), "All done");
  assert.equal(D.boardEmptyText(done, "upcoming"), "All done");
  assert.equal(D.boardEmptyText(none, "today"), "Nothing yet");
  assert.equal(D.boardEmptyText({ ...done, items: [] }, "done"), "Nothing yet");
});

test("heatWeeksDrawn: Home's fixed cells draw the weeks that fit the card, the page all of its weeks", () => {
  // A 393 pt screen: the card's inside is 329 pt, 11 pt cells with 2 pt gaps fit 25 weeks of the 26.
  assert.equal(D.heatWeeksDrawn(26, 329, { cell: 11, gap: 2 }), 25);
  assert.equal(D.heatWeeksDrawn(26, 311, { cell: 11, gap: 2 }), 24);
  assert.equal(D.heatWeeksDrawn(26, 1000, { cell: 11, gap: 2 }), 26);
  // Before the width is known, and without fixed cells: every week.
  assert.equal(D.heatWeeksDrawn(26, 0, { cell: 11, gap: 2 }), 26);
  assert.equal(D.heatWeeksDrawn(12, 329), 12);
});

test("clockTime drops a leading zero and any seconds", () => {
  assert.equal(D.clockTime("09:30"), "9:30");
  assert.equal(D.clockTime("09:30:00"), "9:30");
  assert.equal(D.clockTime("14:05"), "14:05");
});
