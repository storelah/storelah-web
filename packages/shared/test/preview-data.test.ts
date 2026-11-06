import assert from "node:assert/strict";
import { test } from "node:test";

import { MAX_READ_DAYS } from "../src/blocks/catalogue";
import { planBlocks } from "../src/blocks/data";
import { addLocalDays } from "../src/format";
import { bucketLabel } from "../src/records/shape";
import type { BlocksConfig } from "../src/registry/types/blocks";
import { leaderLabel } from "../src/render/leaderboard";
import type { MoneyFacts } from "../src/money/values";
import type { TemplateComponent, TemplateSpec } from "../src/templates/spec";
import * as P from "../src/templates/preview-data";
import { previewComponentData } from "../src/templates/preview-overview";
import { sampleRecords } from "../src/templates/sample";
import { seededSpecs } from "./seeded";

const TODAY = "2026-10-15";

/** What each type's view `preview` calls (src/components/renderer/views/<type>.tsx); form draws no data. */
const previewOf = (t: P.PreviewTable, comp: TemplateComponent, preview?: TemplateSpec["preview"]): unknown =>
  previewComponentData(comp.type, t, comp.config, preview?.today ?? TODAY, new Map(), (preview?.facts ?? null) as MoneyFacts | null);

test("every seeded template previews every component, deterministically", async () => {
  const seeded = await seededSpecs();
  assert.ok(seeded.length > 0);
  for (const { slug, spec } of seeded) {
    const draw = () => {
      const tables = P.previewTables(spec, sampleRecords(spec, TODAY), TODAY);
      return spec.components.map((comp) => {
        const key = (comp.config as { collection: string }).collection;
        const table = tables.get(key);
        assert.ok(table, `${slug}: ${comp.type} reads unknown collection ${key}`);
        assert.ok(table.entries.length > 0, `${slug}: ${key} has no sample entries`);
        return previewOf(table, comp, spec.preview);
      });
    };
    const first = draw();
    assert.deepEqual(draw(), first, `${slug}: the same spec and day drew differently`);
  }
});

test("previewCollection keeps field order and picks the date field", async () => {
  const [{ spec }] = await seededSpecs();
  const c = spec.collections[0];
  const col = P.previewCollection(c);
  assert.equal(col.id, `preview-${c.key}`);
  assert.deepEqual(
    col.fields.map((f) => f.key),
    c.fields.map((f) => f.key),
  );
  assert.ok(col.dateFieldKey === null || c.fields.some((f) => f.key === col.dateFieldKey));
});

test("the empty bucket reads Not set, distinct from a real Other choice and the rolled-up Other series", () => {
  const spec = {
    collections: [
      {
        key: "spend",
        label: "Spending",
        description: "Money spent.",
        fields: [
          { key: "date", label: "Date", type: "date", description: "Day", options: {} },
          { key: "amount", label: "Amount", type: "currency", description: "Amount", options: { currency: "MYR" } },
          {
            key: "category",
            label: "Category",
            type: "select",
            description: "Category",
            options: { choices: [{ value: "food", label: "Food" }, { value: "other", label: "Other" }] },
          },
          { key: "paid", label: "Paid by", type: "select", description: "How", options: { choices: [{ value: "card", label: "Card" }, { value: "other", label: "Other" }] } },
        ],
      },
    ],
  } as unknown as Parameters<typeof P.previewTables>[0];
  const rows = [
    { date: "2026-10-14", amount: 10, category: "food", paid: "card" },
    { date: "2026-10-14", amount: 20, category: "other", paid: "other" },
    { date: "2026-10-15", amount: 30 },
  ];
  const t = P.previewTables(spec, { spend: rows } as never, TODAY).get("spend")!;
  const pie = P.previewChart(t, { collection: "spend", kind: "pie", x: { field: "category", bucket: "value" }, y: { aggregate: "sum", field: "amount" } }, TODAY);
  const labels = pie.series.map((s) => bucketLabel(s.label));
  assert.ok(labels.includes("Other") && labels.includes("Not set"), labels.join());
  assert.equal(new Set(labels).size, labels.length);
  const grouped = P.previewChart(
    t,
    { collection: "spend", kind: "bar", x: { field: "date", bucket: "day" }, y: { aggregate: "sum", field: "amount" }, series: "paid" },
    TODAY,
  );
  const names = grouped.grouped!.series.map((s) => s.label);
  assert.deepEqual(names, ["Card", "Other", "Not set"]);
  const board = P.previewKanban(t, { collection: "spend", groupField: "category" } as never);
  const columns = board.groups.map((g) => g.label);
  assert.ok(columns.includes("Other") && columns.includes("Not set"), columns.join());
  assert.equal(leaderLabel("(none)"), "Not set");
});

// A drinks table that logs water and coffee, with a 2-litre water target: the figures count only what `only` keeps.
const DRINKS = {
  key: "drinks",
  label: "Drinks",
  description: "Each drink.",
  fields: [
    { key: "when", label: "When", type: "datetime" as const, description: "", options: {} },
    { key: "amount", label: "Amount", type: "number" as const, description: "", options: {} },
    { key: "type", label: "Type", type: "select" as const, description: "", options: { choices: [{ value: "water", label: "Water" }, { value: "coffee", label: "Coffee" }] } },
  ],
};

test("a figure's only counts one kind of entry: coffee is not water", () => {
  const at = (day: string) => `${day}T09:00:00+08:00`;
  const records = {
    drinks: [
      { when: at(TODAY), amount: 300, type: "coffee" },
      { when: at(TODAY), amount: 500, type: "water" },
      { when: at("2026-10-14"), amount: 2000, type: "water" },
      { when: at("2026-10-13"), amount: 2500, type: "coffee" },
    ],
  };
  const t = P.previewTables({ collections: [DRINKS] }, records, TODAY).get("drinks")!;
  const only = { field: "type", values: ["water"] };
  const goal = { collection: "drinks", aggregate: "sum" as const, field: "amount", period: "today" as const, target: 2000 };
  assert.equal(P.previewGoal(t, goal, TODAY).value, 800, "without only, every drink counts");
  assert.equal(P.previewGoal(t, { ...goal, only }, TODAY).value, 500);
  assert.equal(P.previewSummary(t, { collection: "drinks", label: "Water today", aggregate: "sum", field: "amount", period: "today", only }, TODAY).value, 500);
  const streak = P.previewStreak(t, { collection: "drinks", field: "amount", min: 2000, only }, TODAY);
  assert.deepEqual(streak.streak, { best: 1, current: 1, lastDay: "2026-10-14" }, "the 2.5 l of coffee on the 13th is not a day at target");
});

// A to-do list on Monday 19 Oct: three due this week, the rest later. "Due this week" is three, not every future one.
test("the current period ends with the period: entries dated after it do not count", () => {
  const MONDAY = "2026-10-19";
  const TODOS = {
    key: "todos",
    label: "To-dos",
    description: "Each task.",
    fields: [
      { key: "due", label: "Due", type: "date" as const, description: "", options: {} },
      { key: "cost", label: "Cost", type: "number" as const, description: "", options: {} },
    ],
  };
  const due = ["2026-10-19", "2026-10-21", "2026-10-22", "2026-10-26", "2026-10-30", "2026-11-03", "2027-01-05"];
  const t = P.previewTables({ collections: [TODOS] }, { todos: due.map((d) => ({ due: d, cost: 10 })) }, MONDAY).get("todos")!;
  const card = (period: "today" | "week" | "month" | "year") =>
    P.previewSummary(t, { collection: "todos", label: "Due", aggregate: "count", period }, MONDAY).value;
  assert.equal(card("week"), 3);
  assert.equal(card("today"), 1);
  assert.equal(card("month"), 5);
  assert.equal(card("year"), 6);
  assert.equal(P.previewGoal(t, { collection: "todos", aggregate: "sum", field: "cost", period: "week", target: 100 }, MONDAY).value, 30);
});

// 19 Oct: RM 1072.40 so far this month; September was RM 1348.20 in all but only RM 704 by the 19th. "vs last month"
// sets the month so far against 1 to 19 Sep, so spending reads as up, not as a drop against the whole of September.
test("a summary's previous figure stops at the same point of the previous period", () => {
  const DAY = "2026-10-19";
  const EXPENSES = {
    key: "expenses",
    label: "Expenses",
    description: "Each expense.",
    fields: [
      { key: "date", label: "Date", type: "date" as const, description: "", options: {} },
      { key: "amount", label: "Amount", type: "number" as const, description: "", options: {} },
    ],
  };
  const rows = [
    { date: "2026-09-01", amount: 400 },
    { date: "2026-09-19", amount: 304 },
    { date: "2026-09-20", amount: 344.2 },
    { date: "2026-09-30", amount: 300 },
    { date: "2026-10-02", amount: 1000 },
    { date: "2026-10-19", amount: 72.4 },
  ];
  const t = P.previewTables({ collections: [EXPENSES] }, { expenses: rows }, DAY).get("expenses")!;
  const cfg = { collection: "expenses", label: "Spent this month", aggregate: "sum" as const, field: "amount", period: "month" as const, compare: "previous" as const, goodDirection: "down" as const };
  assert.deepEqual(P.previewSummary(t, cfg, DAY), { value: 1072.4, previous: 704 });
});

// A log with a day of 26 entries in October: a days read sends each day that has any, first day first, how many it
// has, and the first of them by its sort, at most 24 a day.
test("a days read gives each day its count and its first entries, and keeps to the page", () => {
  const LOG = {
    key: "log",
    label: "Log",
    description: "Each thing done.",
    fields: [
      { key: "what", label: "What", type: "text" as const, description: "", options: {} },
      { key: "date", label: "Date", type: "date" as const, description: "", options: {} },
      { key: "n", label: "N", type: "number" as const, description: "", options: {} },
    ],
  };
  const rows = [
    { what: "late September", date: "2026-09-30", n: 1 },
    ...Array.from({ length: 26 }, (_, i) => ({ what: `busy ${i}`, date: "2026-10-14", n: 26 - i })),
    { what: "second", date: "2026-10-02", n: 2 },
    { what: "first", date: "2026-10-02", n: 1 },
    { what: "November", date: "2026-11-01", n: 1 },
  ];
  const tables = P.previewTables({ collections: [LOG] }, { log: rows }, TODAY);
  const cfg = {
    key: "log_days",
    collection: "log",
    summary: { figure: 0, caption: "done" },
    state: { month: { type: "period", default: "current" } },
    pages: { by: "month", state: "month", from: -1, to: "current" },
    reads: { byDay: { kind: "days", period: { by: "calendar", preset: "month", offset: "page" }, sort: { field: "n", direction: "asc" } } },
    tree: { b: "pager", id: "months", kids: [{ b: "text", id: "t", text: "{page.name}" }] },
  } as unknown as BlocksConfig;
  const data = P.previewBlocks(tables.get("log")!, cfg, TODAY, tables);
  const october = data.pages!["2026-10"].reads.byDay;
  assert.ok(october.kind === "days");
  assert.deepEqual(
    october.days.map((d) => [d.day, d.count, d.rows.length]),
    [
      ["2026-10-02", 2, 2],
      ["2026-10-14", 26, 24],
    ],
  );
  assert.deepEqual(october.days[0].rows.map((r) => r.data.what), ["first", "second"]);
  assert.deepEqual(october.days[1].rows.slice(0, 2).map((r) => r.data.n), [1, 2]);
  const september = data.pages!["2026-09"].reads.byDay;
  assert.deepEqual(september.kind === "days" && september.days.map((d) => d.day), ["2026-09-30"]);
});

test("a days read covers at most its days, the last of a longer period, or the days up to today with none", () => {
  const read = (period?: unknown) =>
    planBlocks({ key: "k", collection: "log", summary: { figure: 0, caption: "x" }, reads: { r: { kind: "days", period } }, tree: { b: "text", id: "t", text: "x" } } as unknown as BlocksConfig, { today: TODAY }).jobs[0].range;
  assert.deepEqual(read({ by: "calendar", preset: "month" }), { from: "2026-10-01", to: "2026-11-01" });
  assert.deepEqual(read({ by: "calendar", preset: "year" }), { from: addLocalDays("2027-01-01", -MAX_READ_DAYS), to: "2027-01-01" });
  assert.deepEqual(read(), { from: addLocalDays(TODAY, 1 - MAX_READ_DAYS), to: addLocalDays(TODAY, 1) });
});
