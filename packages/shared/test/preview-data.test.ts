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
import { previewComponentData, previewRecords } from "../src/templates/preview-overview";
import { sampleRecords, type SampleRow } from "../src/templates/sample";
import { bindSummary } from "../src/blocks/bind";
import { MONTH_CARD, TO_DO_SPEC, WEEK_CARD } from "../src/templates/todo";
import { TO_DO_TODAY } from "../src/templates/todo-sample";
import { defaultSpecs, seededSpecs } from "./seeded";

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

// Lim's To-do on the prototype's Sunday, 15 November: this week is 9 to 15 November. A day's to-dos are each list's dated
// ones, done or not, timed first; an undated one is on no day and counted nowhere, though it was added this week.
test("To-do's week: each list's dated to-dos by day, done ones in the day's list, undated never, and what's left counted", async () => {
  const todo = (await defaultSpecs()).find((d) => d.slug === "todo")!;
  const tables = P.previewTables(todo.spec, previewRecords(todo.spec, TO_DO_TODAY), TO_DO_TODAY);
  const week = P.previewBlocks(tables.get("work")!, WEEK_CARD.config as unknown as BlocksConfig, TO_DO_TODAY, tables);
  assert.deepEqual(week.window, { first: "2026-10-26", current: "2026-11-09", last: "2026-12-07" });
  const page = week.pages!["2026-11-09"];
  assert.deepEqual([page.page.title, page.page.range, week.pages!["2026-11-16"].page.range], ["November", "This week", "16 – 22 Nov"]);
  const byDay = (read: string) => {
    const r = page.reads[read];
    assert.ok(r.kind === "days");
    return Object.fromEntries(r.days.map((d) => [d.day, d.rows.map((row) => `${row.data.what}${row.data.done ? " (done)" : ""}`)]));
  };
  assert.deepEqual(byDay("work"), {
    "2026-11-12": ["Investor call (done)"],
    "2026-11-13": ["Sprint retro (done)", "Reply to Daniel about the API limits (done)", "Fix the login bug on Android"],
    "2026-11-15": ["Review the pricing deck", "Plan the week"],
  });
  assert.deepEqual(byDay("personal"), {
    "2026-11-11": ["Badminton with the gang (done)"],
    "2026-11-13": ["Pay the TNB bill (done)"],
    "2026-11-14": ["Return the library books (done)"],
    "2026-11-15": ["Call Mum", "Buy groceries"],
  });
  // Left this week: Fix the login bug, the pricing deck and Plan the week; Call Mum and the groceries.
  assert.deepEqual(bindSummary(WEEK_CARD.config.summary, { read: week.reads }), { figure: "5", caption: "to do this week", over: false });
  const month = P.previewBlocks(tables.get("work")!, MONTH_CARD.config as unknown as BlocksConfig, TO_DO_TODAY, tables);
  assert.equal(month.pages!["2026-11"].page.title, "This November");
  assert.deepEqual(bindSummary(MONTH_CARD.config.summary, { read: month.reads }), { figure: "17", caption: "to do this month", over: false });
});

// poc.html v68 tdSummary: "You have 1 overdue item and 16 upcoming items". Overdue is still to do and dated before today,
// with no start; upcoming still to do and dated today or later, with no end. A rows read sends the soonest and how many.
test("To-do's summary sets: what's overdue, today's, tomorrow's and the rest of the week's; undated and done ones in none", async () => {
  const todo = (await defaultSpecs()).find((d) => d.slug === "todo")!;
  const tables = P.previewTables(todo.spec, previewRecords(todo.spec, TO_DO_TODAY), TO_DO_TODAY);
  const week = P.previewBlocks(tables.get("work")!, WEEK_CARD.config as unknown as BlocksConfig, TO_DO_TODAY, tables);
  const set = (read: string) => {
    const r = week.reads[read];
    assert.ok(r.kind === "rows");
    return { count: r.count, rows: r.rows.map((row) => `${row.data.date} ${row.data.what}`) };
  };
  assert.deepEqual(set("overWork"), { count: 1, rows: ["2026-11-13 Fix the login bug on Android"] });
  assert.deepEqual(set("overPersonal"), { count: 0, rows: [] });
  // Sunday 15 November: two of each due today, tomorrow on next week's Monday, and nothing left of this week after it.
  assert.equal(set("todayWork").count, 2);
  assert.equal(set("todayPersonal").count, 2);
  // By day, then the timed ones first by their time, then by entry (tdByWhen): Call Mum at 8 pm before the groceries.
  assert.deepEqual(set("todayPersonal").rows, ["2026-11-15 Call Mum", "2026-11-15 Buy groceries"]);
  assert.deepEqual(set("todayWork").rows, ["2026-11-15 Review the pricing deck", "2026-11-15 Plan the week"]);
  assert.deepEqual(set("tomorrowPersonal").rows, ["2026-11-16 Collect parcel at Pos Laju"]);
  assert.deepEqual([set("weekWork").count, set("weekPersonal").count], [0, 0]);
  // What's ahead from today on, with no end.
  assert.deepEqual([week.reads.aheadWork, week.reads.aheadPersonal], [{ kind: "value", value: 9 }, { kind: "value", value: 7 }]);
  // Home's batch reads them too: its summary counts them.
  const home = P.previewBlocks(tables.get("work")!, WEEK_CARD.config as unknown as BlocksConfig, TO_DO_TODAY, tables, null, { surface: "home" });
  assert.deepEqual(Object.keys(home.reads).sort(), Object.keys(week.reads).sort());
});

test("a to-do never ticked is still to do, as Postgres counts it", () => {
  const spec = { collections: TO_DO_SPEC.collections };
  const tables = P.previewTables(spec, { work: [{ what: "Standup", date: TO_DO_TODAY }, { what: "Retro", date: TO_DO_TODAY, done: true }], personal: [] }, TO_DO_TODAY);
  const week = P.previewBlocks(tables.get("work")!, WEEK_CARD.config as unknown as BlocksConfig, TO_DO_TODAY, tables);
  assert.deepEqual(week.reads.workLeft, { kind: "value", value: 1 });
});

test("a preview's rows were added when its spec says, and made-up times stand in for the rest", async () => {
  const todo = (await defaultSpecs()).find((d) => d.slug === "todo")!;
  const work = P.previewTables(todo.spec, previewRecords(todo.spec, TO_DO_TODAY), TO_DO_TODAY).get("work")!;
  const offsite = work.entries.find((e) => e.data.what === "Plan the team offsite")!;
  assert.equal(new Date(offsite.created).toISOString(), "2026-11-15T01:31:00.000Z");
  // With none given, nothing was added after the preview's now, a to-do due later included.
  const plain = P.previewTables({ collections: todo.spec.collections }, previewRecords(todo.spec, TO_DO_TODAY), TO_DO_TODAY).get("work")!;
  assert.ok(plain.entries.every((e) => e.created <= Date.parse(`${TO_DO_TODAY}T12:00:00+08:00`)));
});

// One rule for a yes or no (records/filters.ts isYes): only true is yes, and one never set, or null, is no. A card's
// filter, a page chip and Data's order all read it so; the database reads it the same (src/lib/records.ts yesSql).
test("a yes or no never set reads as no in every filter, and a set one reads as it always did", () => {
  const TASKS = { key: "tasks", label: "Tasks", description: "", fields: [{ key: "what", label: "What", type: "text" as const, description: "", options: {} }, { key: "done", label: "Done", type: "boolean" as const, description: "", options: {} }] };
  const rows: SampleRow[] = [{ what: "ticked", done: true }, { what: "unticked", done: false }, { what: "never", done: null }, { what: "unsaid" }];
  const t = P.previewTables({ collections: [TASKS] }, { tasks: rows }, TODAY).get("tasks")!;
  const found = (op: "eq" | "neq", value: boolean) => {
    const read = P.previewCustom(t, [{ name: "r", kind: "rows", filters: [{ field: "done", op, value }] }], TODAY).r;
    return read.kind === "rows" ? read.rows.map((r) => String(r.what)).sort() : [];
  };
  assert.deepEqual(found("eq", true), ["ticked"]);
  assert.deepEqual(found("neq", false), ["ticked"]);
  assert.deepEqual(found("eq", false), ["never", "unsaid", "unticked"]);
  assert.deepEqual(found("neq", true), ["never", "unsaid", "unticked"]);
  // Before the rule a row never set matched neither; a row set to yes or no matches exactly what it did.
  const before = (op: "eq" | "neq", value: boolean) => rows.filter((r) => r.done != null && (r.done === value) === (op !== "neq")).map((r) => r.what).sort();
  for (const [op, value] of [["eq", true], ["neq", true], ["eq", false], ["neq", false]] as const) {
    assert.deepEqual(found(op, value).filter((w) => w === "ticked" || w === "unticked"), before(op, value), `${op} ${value}`);
  }
  // A chip's "false" keeps them too, as it always has.
  const chip = P.previewSummary(t, { collection: "tasks", label: "Open", aggregate: "count", period: "all", only: { field: "done", values: ["false"] } }, TODAY);
  assert.equal(chip.value, 3);
});

// The same rule groups: a count by a yes or no has a "true" and a "false" bucket, one never set among the "false",
// as `eq false` finds it (records.ts bucketValueSql), in a chart, a board and a filter chip's count alike.
test("grouping by a yes or no puts one never set with the no's", () => {
  const TASKS = { key: "tasks", label: "Tasks", description: "", fields: [{ key: "what", label: "What", type: "text" as const, description: "", options: {} }, { key: "done", label: "Done", type: "boolean" as const, description: "", options: {} }] };
  const rows: SampleRow[] = [{ what: "ticked", done: true }, { what: "unticked", done: false }, { what: "never", done: null }, { what: "unsaid" }];
  const t = P.previewTables({ collections: [TASKS] }, { tasks: rows }, TODAY).get("tasks")!;
  const byDone = P.previewCustom(t, [{ name: "n", kind: "series", aggregate: "count", groupBy: { field: "done", bucket: "value" } }], TODAY).n;
  assert.deepEqual(byDone, { kind: "series", points: [{ label: "false", value: 3 }, { label: "true", value: 1 }] });
  const board = P.previewKanban(t, { collection: "tasks", groupField: "done" } as never);
  assert.deepEqual(board.groups.map((g) => [g.label, g.count]), [["No", 3], ["Yes", 1]]);
  assert.deepEqual(P.previewFilterChips(t, { collection: "tasks", field: "done" } as never).counts, { true: 1, false: 3 });
});
