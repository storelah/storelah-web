import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { WidgetConfig } from "../src/registry/types/widget";
import * as P from "../src/templates/preview-data";
import { previewOverview } from "../src/templates/preview-overview";
import { sampleRecords } from "../src/templates/sample";
import type { TemplateSpec } from "../src/templates/spec";
import type { WidgetData } from "../src/widgets/data";
import { widgetIsEmpty } from "../src/widgets/derive";
import { lifts, SPECS, workouts } from "./widget-fixtures";

const TODAY = "2026-10-21";

const widgetsOf = (spec: TemplateSpec) => {
  const tables = P.previewTables(spec, sampleRecords(spec, TODAY), TODAY);
  return spec.components.map((c) => {
    const cfg = c.config as WidgetConfig;
    return { title: c.title, cfg, data: P.previewWidget(tables.get(cfg.collection)!, cfg, TODAY, tables) };
  });
};
const all = SPECS.flatMap(widgetsOf);
const one = <K extends WidgetData["kind"]>(title: string) =>
  all.find((w) => w.title === title)!.data as WidgetData & { kind: K };

test("every template widget previews its kind, with something to draw, deterministically", () => {
  for (const w of all) {
    assert.equal(w.data.kind, w.cfg.kind, w.title);
    assert.equal(widgetIsEmpty(w.cfg, w.data), false, `${w.title} previews empty`);
  }
  assert.deepEqual(SPECS.flatMap(widgetsOf), all);
});

test("previewOverview draws widget cards with their data", () => {
  for (const spec of SPECS) {
    const cards = previewOverview(spec, TODAY);
    assert.equal(cards.length, spec.components.length, spec.app.slug);
    for (const card of cards) {
      assert.ok(card.result.ok, `${spec.app.slug} ${card.comp.title}`);
      if (card.result.ok) assert.equal((card.result.data as WidgetData).kind, (card.comp.config as WidgetConfig).kind);
    }
  }
});

test("total: this month, the same point last month, the month's range", () => {
  const d = one<"total">("Spent this month");
  assert.deepEqual(d.range, { from: "2026-10-01", to: "2026-11-01" });
  assert.ok(d.value > 0 && d.count > 0);
  assert.ok(d.previous !== null && d.previous > 0);
});

test("daily bars: within the last 7 days", () => {
  const d = one<"daily_bars">("Last 7 days");
  assert.ok(d.days.length > 0 && d.days.every((b) => b.day >= "2026-10-15" && b.day <= TODAY));
  assert.ok(d.days.every((b) => b.value >= 0));
});

test("group share: largest first, total of the groups; most frequent first; each group's latest day", () => {
  const d = one<"group_share">("Where it goes");
  assert.ok(d.groups.length > 1);
  assert.ok(d.groups.every((g, i) => i === 0 || g.value <= d.groups[i - 1].value));
  assert.equal(Math.round(d.total * 100), Math.round(d.groups.reduce((s, g) => s + g.value, 0) * 100));
  const often = one<"group_share">("Adds up");
  assert.ok(often.groups.every((g, i) => i === 0 || (g.count ?? 0) <= (often.groups[i - 1].count ?? 0)));
  assert.ok((often.groups[0].count ?? 0) > 1, "something bought more than once this month");
  const muscles = one<"group_share">("Muscle groups");
  assert.ok(muscles.groups.every((g) => g.last && g.last >= "2026-10-01" && g.last <= TODAY));
});

test("entries: newest first; related counts by day", () => {
  const log: TemplateSpec = {
    app: { name: "Log", slug: "log", description: "Log" },
    collections: [workouts, lifts],
    components: [
      {
        type: "widget",
        version: 1,
        title: "Recent workouts",
        config: {
          collection: "workouts",
          kind: "entries",
          titleField: "name",
          related: { collection: "lifts", label: "exercises" },
        },
      },
    ],
  };
  const [recent] = widgetsOf(log);
  assert.ok(recent.data.kind === "entries");
  assert.ok(recent.data.rows.length > 0 && recent.data.total >= recent.data.rows.length);
  assert.ok(recent.data.related && Object.keys(recent.data.related).every((k) => /^\d{4}-\d{2}-\d{2}$/.test(k)));
});

test("to-dos: today's with the overdue rolled in; the board's open ones first; the longest waiting, oldest first", () => {
  const d = one<"open_items">("Today");
  assert.ok(d.items.length > 0);
  assert.ok(
    d.items.every((i) => !i.done && i.due !== null && i.due <= TODAY),
    "due by today only",
  );
  assert.equal(d.total, d.items.length);
  const board = one<"item_board">("Tasks");
  const firstDone = board.items.findIndex((i) => i.done);
  assert.ok(firstDone === -1 || board.items.slice(firstDone).every((i) => i.done));
  assert.ok(board.items.every((i) => i.due === null || /^\d{4}-\d{2}-\d{2}$/.test(i.due)));
  assert.ok(board.items.some((i) => i.time !== null));
  assert.ok(
    board.items.some((i) => !i.done && i.due === null),
    "a task with no date",
  );
  const waiting = one<"open_items">("Putting off");
  assert.ok(waiting.items.length > 0);
  assert.ok(waiting.items.every((i) => !i.done && !!i.added && i.added < "2026-10-14"));
  assert.ok(waiting.items.every((i, k) => k === 0 || i.added! >= waiting.items[k - 1].added!));
});

test("week bars and week days: this week's days; a streak of days and of weeks", () => {
  const bars = one<"week_bars">("Done this week");
  assert.ok(bars.days.every((b) => b.day >= "2026-10-19" && b.day <= "2026-10-25"));
  const week = one<"week_days">("This week");
  assert.ok(week.days.every((b) => b.day >= "2026-10-19" && b.day <= "2026-10-25"));
  assert.ok(week.streak.lastDay !== null && week.streak.best >= week.streak.current);
  assert.ok(week.weeks && week.weeks.best >= 1 && week.weeks.best >= week.weeks.current);
});

test("heatmap: 52 weeks to today; progress: the most-logged lines, their weeks; a cost's days used", () => {
  const heat = one<"heatmap">("This month");
  assert.ok(heat.days.every((b) => b.day >= "2025-10-27" && b.day <= TODAY));
  const { lines } = one<"progress">("Heaviest set");
  assert.ok(lines.length > 1 && lines.length <= 5);
  assert.ok(lines.every((l, i) => i === 0 || l.count <= lines[i - 1].count));
  for (const l of lines) {
    assert.ok(l.points.length > 0, l.group);
    assert.ok(
      l.points.every((p, i) => p.week >= "2026-08-03" && (i === 0 || p.week > l.points[i - 1].week)),
      l.group,
    );
    assert.ok(
      l.points.every((p) => p.value > 0 && typeof p.detail === "number"),
      l.group,
    );
  }
  const { used } = one<"cost_per_use">("Cost per visit");
  assert.ok(used > 0 && used <= 21);
});

test("an empty table previews as empty for every kind but a cost (the cost itself is its figure)", () => {
  for (const spec of SPECS) {
    const tables = P.previewTables(spec, {}, TODAY);
    for (const c of spec.components) {
      const cfg = c.config as WidgetConfig;
      const data = P.previewWidget(tables.get(cfg.collection)!, cfg, TODAY, tables);
      assert.equal(widgetIsEmpty(cfg, data), cfg.kind !== "cost_per_use", c.title);
    }
  }
});

describe("as the server reads them (records.ts itemRows, groupStats, groupMaxRows, progressRows)", () => {
  const todo = SPECS.find((s) => s.app.slug === "todo")!;
  const gym = SPECS.find((s) => s.app.slug === "exercise")!;
  const finance = SPECS.find((s) => s.app.slug === "finance")!;
  const cfgOf = (spec: TemplateSpec, title: string) =>
    spec.components.find((c) => c.title === title)!.config as WidgetConfig;
  const taskRows = [
    { title: "undated", due: null, done: false },
    { title: "later", due: "2026-10-25T09:00:00+08:00", done: false },
    { title: "soon", due: "2026-10-21T14:00:00+08:00", done: false },
    { title: "blank due", due: "", done: false },
    { title: "late", due: "2026-10-19T09:00:00+08:00", done: false },
    ...Array.from({ length: 22 }, (_, i) => ({
      title: `done ${i}`,
      due: null,
      done: true,
      done_at: `2026-10-${String(i + 1).padStart(2, "0")}T10:00:00+08:00`,
    })),
    { title: "done, no time", due: null, done: true },
  ];
  const tables = P.previewTables(todo, { tasks: taskRows }, TODAY);
  const tasks = tables.get("tasks")!;

  test("an undated to-do has no due day or time and comes last; total counts the open ones", () => {
    const d = P.previewWidget(tasks, { ...cfgOf(todo, "Today"), period: undefined }, TODAY, tables);
    assert.ok(d.kind === "open_items");
    assert.deepEqual(
      d.items.map((i) => [i.title, i.due, i.time]),
      [
        ["late", "2026-10-19", "09:00"],
        ["soon", "2026-10-21", "14:00"],
        ["later", "2026-10-25", "09:00"],
        ["undated", null, null],
        ["blank due", null, null],
      ],
    );
    assert.equal(d.total, 5);
  });

  test("a list of today's holds the dated ones due by today's end, the overdue first; total counts just those", () => {
    const d = P.previewWidget(tasks, cfgOf(todo, "Today"), TODAY, tables);
    assert.ok(d.kind === "open_items");
    assert.deepEqual(
      d.items.map((i) => i.title),
      ["late", "soon"],
    );
    assert.equal(d.total, 2);
  });

  test("an item board adds the 20 most recently done, newest first, undone-at last", () => {
    const d = P.previewWidget(tasks, cfgOf(todo, "Tasks"), TODAY, tables);
    assert.ok(d.kind === "item_board");
    const done = d.items.filter((i) => i.done);
    assert.equal(done.length, 20);
    assert.deepEqual(
      done.slice(0, 2).map((i) => i.title),
      ["done 21", "done 20"],
    );
    assert.equal(done[0].doneAt, "2026-10-22T10:00:00+08:00");
    assert.equal(d.total, 5);
  });

  test("a group is one whatever its case and spaces, shown as last written, counted, with its latest day", () => {
    const t = P.previewTables(
      finance,
      {
        expenses: [
          { date: "2026-10-01", item: "Teh tarik", amount: 2.8 },
          { date: "2026-10-05", item: "teh tarik ", amount: 2.8 },
          { date: "2026-10-08", item: " TEH TARIK", amount: 3 },
          { date: "2026-10-09", item: "GrabFood", amount: 32 },
          { date: "2026-10-02", item: "GrabFood", amount: 28 },
          { date: "2026-09-29", item: "Teh tarik", amount: 2.8 },
        ],
      },
      TODAY,
    );
    const d = P.previewWidget(t.get("expenses")!, cfgOf(finance, "Adds up"), TODAY, t);
    assert.ok(d.kind === "group_share");
    assert.deepEqual(d.groups, [
      { label: " TEH TARIK".trim(), value: 8.6, count: 3, last: "2026-10-08" },
      { label: "GrabFood", value: 60, count: 2, last: "2026-10-09" },
    ]);
    assert.equal(d.total, 68.6);
  });

  test("top values: one group whatever its case and spaces, shown as last written", () => {
    const ex = P.previewTables(
      gym,
      {
        lifts: [
          { date: "2026-10-01", exercise: "Bench Press", weight: 60 },
          { date: "2026-10-05", exercise: "bench press ", weight: 70 },
          { date: "2026-10-08", exercise: " BENCH PRESS", weight: 70 },
          { date: "2026-10-30", exercise: "bench press", weight: 99 },
          { date: "2026-10-02", exercise: "Squat", weight: 100 },
        ],
      },
      TODAY,
    );
    const tops: WidgetConfig = {
      collection: "lifts",
      kind: "top_values",
      groupBy: "exercise",
      aggregate: "max",
      field: "weight",
    };
    const d = P.previewWidget(ex.get("lifts")!, tops, TODAY, ex);
    assert.ok(d.kind === "top_values");
    assert.deepEqual(d.tops, [
      { group: "Squat", value: 100, day: "2026-10-02" },
      { group: "BENCH PRESS", value: 70, day: "2026-10-05" },
    ]);
  });

  test("progress: the heaviest each week with the reps of that set, the most-logged line first", () => {
    const ex = P.previewTables(
      gym,
      {
        lifts: [
          { date: "2026-10-12", exercise: "Bench press", weight: 50, reps: 8 },
          { date: "2026-10-14", exercise: "bench press", weight: 52.5, reps: 6 },
          { date: "2026-10-14", exercise: "Bench press", weight: 52.5, reps: 8 },
          { date: "2026-10-19", exercise: "Bench press", weight: 55, reps: 8 },
          { date: "2026-10-20", exercise: "Squat", weight: 80, reps: 8 },
          { date: "2026-10-20", exercise: "Pull-ups", reps: 10 },
          // Outside the 12 weeks.
          { date: "2026-07-01", exercise: "Squat", weight: 60, reps: 8 },
          { date: "2026-07-02", exercise: "Squat", weight: 60, reps: 8 },
          { date: "2026-07-03", exercise: "Squat", weight: 60, reps: 8 },
        ],
      },
      TODAY,
    );
    const d = P.previewWidget(ex.get("lifts")!, cfgOf(gym, "Heaviest set"), TODAY, ex);
    assert.ok(d.kind === "progress");
    assert.deepEqual(d.lines, [
      {
        group: "Bench press",
        count: 4,
        points: [
          { week: "2026-10-12", value: 52.5, detail: 8 },
          { week: "2026-10-19", value: 55, detail: 8 },
        ],
      },
      { group: "Squat", count: 1, points: [{ week: "2026-10-19", value: 80, detail: 8 }] },
    ]);
  });
});
