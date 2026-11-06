import assert from "node:assert/strict";
import { mock, test } from "node:test";

import { Value } from "@sinclair/typebox/value";

import type { FieldLike } from "../src/domain/dto";
import type { CustomResult } from "../src/records/component-data";
import { CustomV1, lintCustom, type CustomBlock, type CustomConfig } from "../src/registry/custom";
import { burndownPace, burndownSeries, burndownVerdict, paceDash } from "../src/render/burndown";
import { calendarMonth, calendarThresholds } from "../src/render/calendar";
import { byValue, choicesOf } from "../src/render/choices";
import { cardFill, onColorTokens } from "../src/render/color-card";
import { barsOf, chartOf, customCtx, customLook, fill, groups, heroFill, holds, iconFor, progressOf, resolve, rowsOf, shortOf, show } from "../src/render/custom";
import { goalPace, goalStatus } from "../src/render/goal";
import { heatLevel, heatMix, heatThresholds } from "../src/render/heat-scale";
import { heatDayName, heatmapFormat, hourGrid, spanLabel, yearGrid } from "../src/render/heatmap";
import { kanbanDate, kanbanTotal } from "../src/render/kanban";
import { donutCenter, donutCenterValue, fitFontSize, scaledMeasure } from "../src/render/donut";
import { compareChip, summaryPeriodHint } from "../src/render/summary";
import { fullTableConfig } from "../src/render/table";
import { upcomingDayText, upcomingRelative } from "../src/render/upcoming";

/** Intl's currency text separates "RM" with a no-break space; compare on plain spaces. */
const sp = (s: string) => s.replace(/\s/g, " ");

// The Spending sample (web src/lib/samples.ts), trimmed to what these functions read.
const FIELDS: FieldLike[] = [
  { key: "item", label: "Item", type: "text", options: {} },
  { key: "amount", label: "Amount", type: "currency", options: { currency: "MYR" } },
  {
    key: "category",
    label: "Category",
    type: "select",
    options: {
      choices: [
        { value: "food", label: "Food & drink" },
        { value: "transport", label: "Transport" },
      ],
    },
  },
  { key: "paid", label: "Paid", type: "boolean", options: {} },
  { key: "spent_at", label: "Spent at", type: "datetime", options: {} },
];
const SPENDING = { key: "expenses", fields: FIELDS };

const CONFIG: CustomConfig = {
  collection: "expenses",
  queries: [
    { name: "total", kind: "value", aggregate: "sum", field: "amount", period: "month" },
    { name: "entries", kind: "value", aggregate: "count" },
    { name: "by_category", kind: "series", aggregate: "sum", field: "amount", groupBy: { field: "category", bucket: "value" } },
    { name: "recent", kind: "rows", limit: 3 },
  ],
  blocks: [],
} as unknown as CustomConfig;
const DATA: Record<string, CustomResult> = {
  total: { kind: "value", value: 1234.5 },
  entries: { kind: "value", value: 12 },
  by_category: { kind: "series", points: [{ label: "Food & drink", value: 300 }, { label: "Transport", value: 120 }] },
  recent: { kind: "rows", rows: [{ item: "Nasi lemak", amount: 5, category: "food" }, { item: "Grab", amount: 18.4, category: "transport" }] },
};
const ctx = customCtx(CONFIG, DATA, FIELDS);

test("custom values: literals, queries, row fields and arithmetic keep the right unit", () => {
  assert.deepEqual(resolve(ctx, { number: 3 }), { value: 3 });
  assert.equal(resolve(ctx, { query: "total" }).field?.key, "amount");
  assert.equal(resolve(ctx, { query: "entries" }).field, undefined, "a count has no unit");
  assert.equal(resolve(ctx, { query: "missing" }).value, 0);
  assert.equal(resolve(ctx, { field: "amount" }, { amount: "7.5" }).value, 7.5);
  assert.equal(resolve(ctx, { field: "amount" }, { amount: "n/a" }).value, 0);
  assert.equal(resolve(ctx, { op: "sub", a: { number: 2000 }, b: { query: "total" } }).field?.key, "amount");
  assert.deepEqual(resolve(ctx, { op: "div", a: { query: "total" }, b: { number: 0 } }), { value: 0, field: undefined });
  assert.equal(resolve(ctx, { op: "max", a: { number: 2 }, b: { number: 5 } }).value, 5);
});

test("custom numbers: show and shortOf by format", () => {
  const total = resolve(ctx, { query: "total" });
  assert.equal(sp(show(total)), "RM 1,234.50");
  assert.equal(sp(show({ value: 1234.567 }, "number")), "1,234.57");
  assert.equal(sp(show({ value: 0.425 }, "percent")), "43%");
  assert.equal(sp(show({ value: 9 }, "currency")), "RM 9.00");
  assert.deepEqual({ ...shortOf(total), short: sp(shortOf(total).short) }, { short: "RM 1.2K", full: shortOf(total).full });
  assert.deepEqual(shortOf({ value: 0.5 }, "percent"), { short: "50%", full: "50%" });
});

test("custom text: placeholders from the row, value queries and today", () => {
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-10-01T16:30:00Z") });
  try {
    assert.equal(fill(ctx, "{today}"), "Friday, 2 October");
  } finally {
    mock.timers.reset();
  }
  assert.equal(sp(fill(ctx, "Spent {total} on {entries}")), "Spent RM 1,234.50 on 12");
  assert.equal(fill(ctx, "{item}: {category}", { item: "Kopi", category: "food" }), "Kopi: Food & drink");
  assert.equal(fill(ctx, "{item}", { item: null }), "—");
  assert.equal(fill(ctx, "{unknown}"), "{unknown}");
});

test("custom series picks: the best or worst group's number and name, not the single largest entry", () => {
  // "Average sale per channel": the headline must be the best channel's average (48.12, Phone order), not max(total).
  const cfg = {
    ...CONFIG,
    queries: [...CONFIG.queries, { name: "avg_by_channel", kind: "series", aggregate: "avg", field: "amount", groupBy: { field: "category", bucket: "value" } }],
  } as CustomConfig;
  const data: Record<string, CustomResult> = {
    ...DATA,
    avg_by_channel: { kind: "series", points: [{ label: "Delivery", value: 47.99 }, { label: "Phone order", value: 48.12 }, { label: "Walk-in", value: 41.08 }] },
  };
  const c = customCtx(cfg, data, FIELDS);
  const top = resolve(c, { series: "avg_by_channel", pick: "top" });
  assert.deepEqual([top.value, top.field?.key], [48.12, "amount"]);
  assert.equal(resolve(c, { series: "avg_by_channel", pick: "bottom" }).value, 41.08);
  assert.equal(sp(fill(c, "{avg_by_channel.top} averages {total}")), "Phone order averages RM 1,234.50");
  assert.equal(fill(c, "Slowest: {avg_by_channel.bottom}"), "Slowest: Walk-in");
  // Arithmetic and conditions take a pick as an operand.
  assert.equal(Math.round(resolve(c, { op: "sub", a: { series: "avg_by_channel", pick: "top" }, b: { series: "avg_by_channel", pick: "bottom" } }).value * 100), 704);
  // Empty or wrong-kind series: 0 and a dash, never a stale or made-up group.
  const empty = customCtx(cfg, { ...data, avg_by_channel: { kind: "series", points: [] } }, FIELDS);
  assert.equal(resolve(empty, { series: "avg_by_channel", pick: "top" }).value, 0);
  assert.equal(fill(empty, "{avg_by_channel.top}"), "—");
  assert.equal(resolve(c, { series: "total", pick: "top" }).value, 0);
  assert.equal(fill(c, "{total.top}"), "{total.top}");
});

test("custom checks: series picks must name a series query, in values and in text", () => {
  const view = {
    collection: "expenses",
    wide: false,
    queries: [
      { name: "avg_by_category", kind: "series", aggregate: "avg", field: "amount", groupBy: { field: "category", bucket: "value" } },
      { name: "total", kind: "value", aggregate: "sum", field: "amount" },
    ],
    blocks: [
      { type: "hero", value: { series: "avg_by_category", pick: "top" }, aside: "{avg_by_category.top}", caption: "Best average sale" },
      { type: "stat", label: "Slowest: {avg_by_category.bottom}", value: { series: "avg_by_category", pick: "bottom" } },
    ],
  };
  assert.ok(Value.Check(CustomV1, view), "a series pick is part of the vocabulary");
  assert.deepEqual(lintCustom(view as CustomConfig, FIELDS), []);
  const bad = {
    ...view,
    blocks: [
      { type: "hero", value: { series: "total", pick: "top" }, aside: "{total.top}" },
      { type: "stat", label: "{nope.bottom} {nope}", value: { number: 1 } },
    ],
  };
  assert.deepEqual(lintCustom(bad as CustomConfig, FIELDS), [
    "blocks[0] (hero): query total is a value query, expected series",
    "blocks[0] (hero): placeholder {total.top} needs a series query named total",
    "blocks[1] (stat): placeholder {nope.bottom} needs a series query named nope",
    "blocks[1] (stat): placeholder {nope} is neither a value query",
  ]);
  // The saved config behind the bug: a value query named as an average that is really max(total), the single biggest sale.
  const maxAsAverage = { ...view, queries: [...view.queries, { name: "top_channel_avg", kind: "value", aggregate: "max", field: "amount" }] };
  const [err, ...more] = lintCustom(maxAsAverage as CustomConfig, FIELDS);
  assert.equal(more.length, 0);
  assert.match(err, /^queries\[2\] \(top_channel_avg\): the name says an average but the aggregate is max, which reads one single entry; .*"pick": "top"/);
  const named = (name: string, aggregate: string) => lintCustom({ ...view, queries: [...view.queries, { name, kind: "value", aggregate, field: "amount" }] } as CustomConfig, FIELDS);
  assert.deepEqual([named("avg_sale", "avg"), named("biggest_sale", "max"), named("savings_goal", "sum")], [[], [], []]);
  assert.equal(named("average", "sum").length, 1);
});

test("custom blocks: every kind resolves", () => {
  const kinds = (b: CustomBlock) => b.type;
  const blocks: CustomBlock[] = [
    { type: "hero", value: { query: "total" }, eyebrow: "{today}" },
    { type: "heading", text: "Month" },
    { type: "text", text: "{entries} entries" },
    { type: "stat", label: "Total", value: { query: "total" } },
    { type: "stat", label: "Entries", value: { query: "entries" } },
    { type: "progress", label: "Budget", value: { query: "total" }, max: { number: 1000 }, style: "ring" },
    { type: "badge", text: "Over", tone: "bad", when: { value: { query: "total" }, op: "gt", than: { number: 1000 } } },
    { type: "icon", icon: "money" },
    { type: "bars", title: "By category", series: "by_category" },
    { type: "chart", title: "By category", kind: "bar", series: "by_category" },
    { type: "divider" },
    { type: "repeat", rows: "recent", columns: 2, items: [{ type: "heading", text: "{item}" }] },
  ];
  assert.deepEqual(new Set(blocks.map(kinds)).size, 11);
  // Stats and rings sit side by side; everything else on its own line.
  assert.deepEqual(groups(blocks).map((g) => g.map(kinds)), [["hero"], ["heading"], ["text"], ["stat", "stat", "progress"], ["badge"], ["icon"], ["bars"], ["chart"], ["divider"], ["repeat"]]);

  const ring = progressOf(ctx, blocks[5] as Extract<CustomBlock, { type: "progress" }>);
  assert.deepEqual([ring.ratio, ring.over, ring.pct], [1, true, "100%"]);
  const half = progressOf(ctx, { type: "progress", label: "x", value: { number: 1 }, max: { number: 4 }, style: "bar" });
  assert.deepEqual([half.ratio, half.over, half.pct], [0.25, false, "25%"]);
  assert.equal(progressOf(ctx, { type: "progress", label: "x", value: { number: 1 }, max: { number: 0 }, style: "bar" }).ratio, 0);

  const badge = blocks[6] as Extract<CustomBlock, { type: "badge" }>;
  assert.equal(holds(ctx, badge.when!), true);
  assert.equal(holds(ctx, { value: { number: 1 }, op: "neq", than: { number: 1 } }), false);

  const icon: Extract<CustomBlock, { type: "icon" }> = { type: "icon", icon: "money", tone: "neutral", cases: [{ field: "paid", equals: true, icon: "check", tone: "ok" }] };
  assert.deepEqual(iconFor(icon, { paid: true }), { icon: "check", tone: "ok" });
  assert.deepEqual(iconFor(icon, { paid: false }), { icon: "money", tone: "neutral" });

  const bars = barsOf(ctx, blocks[8] as Extract<CustomBlock, { type: "bars" }>);
  assert.deepEqual([bars.points.length, bars.top, bars.field?.key], [2, 300, "amount"]);
  assert.deepEqual(barsOf(ctx, { type: "bars", title: "x", series: "total" }).points, []);

  const chart = chartOf(ctx, blocks[9] as Extract<CustomBlock, { type: "chart" }>);
  assert.deepEqual(chart.config, { collection: "expenses", kind: "bar", x: { field: "category", bucket: "value" }, y: { aggregate: "sum", field: "amount" } });
  assert.equal(chart.series.length, 2);

  assert.equal(rowsOf(ctx, blocks[11] as Extract<CustomBlock, { type: "repeat" }>).length, 2);
  assert.deepEqual(rowsOf(ctx, { type: "repeat", rows: "total", columns: 1, items: [{ type: "divider" } as never] }), []);
});

test("custom look: hero fill, and the alert's colour and verdict while it holds", () => {
  assert.deepEqual(customLook(ctx), { hero: false, color: "blue", verdict: undefined });
  const alerting = customCtx({ ...CONFIG, look: { style: "hero", color: "green", alert: { when: { value: { query: "total" }, op: "gt", than: { number: 1000 } }, color: "red", text: "Over" } } }, DATA, FIELDS);
  assert.deepEqual(customLook(alerting), { hero: true, color: "red", verdict: "Over" });
  assert.equal(heroFill("ink"), "#0a0a0a");
  assert.match(heroFill("blue"), /^#[0-9a-f]{6}$/i);
});

test("choices: select and boolean choices, counts keyed back to stored values", () => {
  assert.deepEqual(choicesOf(SPENDING, "category").map((c) => c.value), ["food", "transport"]);
  assert.deepEqual(choicesOf(SPENDING, "paid"), [{ value: "true", label: "Paid" }, { value: "false", label: "Not paid" }]);
  assert.deepEqual(choicesOf(SPENDING, "nope"), []);
  assert.deepEqual(byValue(SPENDING, "category", [{ label: "Food & drink", value: 2 }, { label: "(none)", value: 1 }]), { food: 2, "(none)": 1 });
  assert.deepEqual(byValue(SPENDING, "paid", [{ label: "true", value: 1 }, { label: "false", value: 3 }]), { true: 1, false: 3 });
});

test("color card: fill and re-declared tokens", () => {
  assert.equal(cardFill("plain", ["#123456"]), undefined);
  assert.equal(cardFill("color", ["#123456"]), "#123456");
  assert.equal(cardFill("color"), "#2563eb");
  const t = onColorTokens("#123456");
  assert.equal(t["--color-data-ink"], "#123456");
  assert.equal(t["--heat-22"], "rgb(255 255 255 / 0.24)");
  assert.equal(t["--heat-ink-100"], "#123456");
});

test("goal, summary and burn-down verdicts", () => {
  assert.deepEqual(goalStatus(50, 100, "up", 0.5), { ratio: 0.5, remaining: 50, tone: "ok", verdict: "On track" });
  assert.equal(goalStatus(30, 100, "up", 0.5).verdict, "Far behind");
  assert.equal(goalStatus(90, 100, "down").verdict, "Near limit");
  assert.equal(goalStatus(110, 100, "down").tone, "bad");
  assert.equal(goalPace({ period: "today" }, 0.4), null);
  assert.equal(goalPace({ period: "month", pace: false }, 0.4), null);
  assert.equal(goalPace({ period: "month" }, 0.4), 0.4);

  assert.deepEqual(compareChip(5, 5), { tone: "neutral", text: "No change" });
  assert.deepEqual(compareChip(200, 1), { tone: "ok", text: "▲ >999%" });

  const range = { from: "2026-10-01", to: "2026-11-01" };
  const pace = burndownPace(310, range, "2026-10-10", 200);
  assert.deepEqual([pace.total, pace.elapsed, pace.left, pace.tone], [31, 10, 110, "warn"]);
  const s = burndownSeries(310, range, "2026-10-02", [{ day: "2026-10-01", count: 1, value: 10 }, { day: "2026-10-02", count: 1, value: 5 }, { day: "2026-10-05", count: 1, value: 99 }]);
  assert.deepEqual([s.actual.slice(0, 3), s.ideal[0], s.ideal[30], s.spent], [[10, 15, null], 10, 310, 15]);
  assert.equal(burndownVerdict(pace, 310, (v) => String(Math.round(v))), "On pace to overspend by 310");
  assert.equal(burndownVerdict(burndownPace(310, range, "2026-09-30", 0), 310, String), "Not started");
  // The even-pace line is a target: dashed unless an app asks for solid.
  assert.deepEqual([paceDash(undefined), paceDash("dashed"), paceDash("solid")], [[5, 5], [5, 5], undefined]);
});

test("calendar, upcoming, kanban and heatmap layouts", () => {
  const oct = calendarMonth("2026-10-15");
  assert.equal(oct.month, "October 2026");
  assert.deepEqual(oct.cells.slice(0, 4), [null, null, null, 1], "1 Oct 2026 is a Thursday");
  assert.equal(oct.cells.length, 34);
  assert.equal(oct.keyOf(5), "2026-10-05");
  assert.deepEqual(calendarThresholds(undefined, 8, true), [1, 2, 4, 6]);
  assert.deepEqual(calendarThresholds(undefined, 0, false), [0.01]);

  // The CSS-grid heat scale: quartiles of the active cells, one huge day does not flatten the rest.
  assert.deepEqual(heatThresholds([5, 10, 15, 20, 25], [], true), [5, 10, 15, 20], "given steps, capped at HEAT_SHADES");
  assert.deepEqual(heatThresholds(undefined, [0, 0], true), [1]);
  assert.deepEqual(heatThresholds(undefined, [], false), [0.01]);
  assert.deepEqual(heatThresholds(undefined, [0, 1, 2, 3, 4, 5, 6, 7, 100], true), [1, 3, 5, 7]);
  assert.deepEqual(heatThresholds(undefined, [1, 1, 1, 1], true), [1, 2, 3, 4], "small counts keep one step per count");
  assert.deepEqual(heatThresholds(undefined, [9, 9, 9, 9], true), [1, 9], "equal steps collapse");
  assert.deepEqual(heatThresholds(undefined, [0.5, 1.234, 2, 9], false), [0.01, 1.23, 2, 9]);
  assert.equal(heatLevel(0, [1, 3, 5, 7]), 0);
  assert.equal(heatLevel(4, [1, 3, 5, 7]), 2);
  assert.equal(heatLevel(100, [1, 3, 5, 7]), 4);
  assert.equal(heatMix(4, 4), 100);
  assert.equal(heatMix(1, 4), 22);
  assert.equal(heatMix(1, 1), 100, "one step is the full data colour");
  assert.equal(heatMix(1, 2), 45);

  assert.equal(upcomingDayText("2026-10-16"), "Fri 16 Oct");
  assert.deepEqual(upcomingRelative("2026-10-15", { date: "2026-10-12", overdue: true }), { label: "3d overdue", tone: "bad" });
  assert.deepEqual(upcomingRelative("2026-10-15", { date: "2026-10-15", overdue: false }), { label: "Today", tone: "warn" });
  assert.equal(upcomingRelative("2026-10-15", { date: "2026-10-17", overdue: false }).label, "Sat");
  assert.equal(upcomingRelative("2026-10-15", { date: "2026-10-27", overdue: false }).label, "in 12d");

  assert.equal(kanbanDate("2026-10-14", { type: "date" }), "14 Oct");
  assert.equal(kanbanDate("2026-10-14T01:30:00Z", { type: "datetime" }), "14 Oct, 9:30 am");
  assert.equal(kanbanTotal([{ count: 2 }, { count: 3 }]), 5);

  const year = yearGrid("2026-10-15");
  assert.equal(year.first, "2025-10-16");
  assert.equal(year.start, "2025-10-13");
  assert.equal(year.weeks, 53);
  assert.deepEqual(year.months.slice(0, 2), [{ col: 2, label: "Nov" }, { col: 7, label: "Dec" }], "the cut-off October gives way");
  assert.equal(heatDayName("2026-10-10"), "Sat, 10 Oct 2026");
  assert.equal(spanLabel(9, 12), "9 am–12 pm");
  const grid = hourGrid([{ weekday: 1, hour: 10, count: 1, value: 2 }, { weekday: 1, hour: 11, count: 1, value: 3 }, { weekday: 9, hour: 1, count: 1, value: 9 }], 3);
  assert.deepEqual([grid.length, grid[0].length, grid[0][3]], [7, 8, 5]);
  assert.equal(heatmapFormat({ aggregate: "count" }).full(1), "1 entry");
  assert.equal(sp(heatmapFormat({ aggregate: "sum" }, FIELDS[1]).short(1500)), "RM 1.5K");
});

test("fullTableConfig: every field, newest first by the date field", () => {
  assert.deepEqual(fullTableConfig(SPENDING), { collection: "expenses", columns: ["item", "amount", "category", "paid", "spent_at"], sort: { field: "spent_at", direction: "desc" }, limit: 50 });
  assert.equal(fullTableConfig({ key: "notes", fields: [FIELDS[0]] }).sort, undefined);
});

test("compareChip: New is neutral, and the colour follows the metric's polarity", () => {
  // No previous period to compare with: grey, no arrow, whichever way is good.
  assert.deepEqual(compareChip(809, 0, "down"), { tone: "neutral", text: "New" });
  assert.deepEqual(compareChip(5, 0), { tone: "neutral", text: "New" });
  // Lower is better (spending): up is red ▲, down is green ▼.
  assert.deepEqual(compareChip(6, 5, "down"), { tone: "bad", text: "▲ 20%" });
  assert.deepEqual(compareChip(4, 5, "down"), { tone: "ok", text: "▼ 20%" });
  // Higher is better (the default): up is green ▲, down is red ▼.
  assert.deepEqual(compareChip(6, 5, "up"), { tone: "ok", text: "▲ 20%" });
  assert.deepEqual(compareChip(6, 5), { tone: "ok", text: "▲ 20%" });
  assert.deepEqual(compareChip(4, 5), { tone: "bad", text: "▼ 20%" });
});

test("summaryPeriodHint: the period only when the title does not name it", () => {
  assert.equal(summaryPeriodHint("Spent this month", "month"), undefined);
  assert.equal(summaryPeriodHint("Total spent", "month"), "This month");
  assert.equal(summaryPeriodHint("Entries", "week"), "This week");
  assert.equal(summaryPeriodHint("Entries", "all"), "All time");
  assert.equal(summaryPeriodHint("Total spent", "all"), undefined);
  assert.equal(summaryPeriodHint("Calories today", "today"), undefined);
  assert.equal(summaryPeriodHint("Entries", undefined), undefined);
});

test("donutCenterValue: compact, no cents", () => {
  const myr: Pick<FieldLike, "type" | "options"> = { type: "currency", options: { currency: "MYR" } };
  assert.equal(sp(donutCenterValue(809, myr)), "RM 809");
  assert.equal(sp(donutCenterValue(809.4, myr)), "RM 809");
  assert.equal(sp(donutCenterValue(1234.5, myr)), "RM 1.2K");
  assert.equal(sp(donutCenterValue(12345, myr)), "RM 12K");
  assert.equal(sp(donutCenterValue(9960, myr)), "RM 10K");
  assert.equal(donutCenterValue(42), "42");
  assert.equal(donutCenterValue(3456, { type: "number", options: { unit: "kg" } }), "3.5K kg");
});

test("fitFontSize: the largest size whose line fits the hole, never under the minimum", () => {
  // 10 px a character at size 20 (0.5 em): "RM 809.00" (9 characters) is 90 px at 20 px.
  const nine = scaledMeasure(90, 20);
  // A 160 px hole: the chord at 24 px is sqrt(160² - 28.8²) ≈ 157 px, less 16 px padding ≈ 141: 24 fits.
  assert.equal(fitFontSize(nine, 160), 24);
  // A 90 px hole: shrink until the text fits the chord.
  const size = fitFontSize(nine, 90);
  assert.ok(size < 24 && size > 11);
  const h = size * 1.2;
  assert.ok(nine(size) <= Math.sqrt(90 * 90 - h * h) - 16);
  assert.ok(nine(size + 1) > Math.sqrt(90 * 90 - (size + 1) * 1.2 * (size + 1) * 1.2) - 16);
  // Nothing fits a tiny hole: the minimum.
  assert.equal(fitFontSize(nine, 20), 11);
  assert.equal(fitFontSize(nine, 20, { min: 9 }), 9);
});

test("donutCenter: a total only for a sum or a count", () => {
  const myr: Pick<FieldLike, "type" | "options"> = { type: "currency", options: { currency: "MYR" } };
  assert.equal(sp(donutCenter("sum", [500, 309], myr)!), "RM 809");
  // A count is entries, never ringgit, even when the chart names a currency field.
  assert.equal(donutCenter("count", [3, 4], myr), "7");
  assert.equal(donutCenter("avg", [450, 300], myr), null);
  assert.equal(donutCenter("min", [1, 2]), null);
  assert.equal(donutCenter("max", [1, 2]), null);
});
