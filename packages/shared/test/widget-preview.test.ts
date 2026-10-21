import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { WidgetConfig } from "../src/registry/types/widget";
import * as P from "../src/templates/preview-data";
import { previewOverview } from "../src/templates/preview-overview";
import { sampleRecords } from "../src/templates/sample";
import type { TemplateSpec } from "../src/templates/spec";
import type { WidgetData } from "../src/widgets/data";
import { widgetIsEmpty } from "../src/widgets/derive";
import { SPECS } from "./widget-fixtures";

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

test("group share: largest first, total of the groups", () => {
  const d = one<"group_share">("By category");
  assert.ok(d.groups.length > 1);
  assert.ok(d.groups.every((g, i) => i === 0 || g.value <= d.groups[i - 1].value));
  assert.equal(Math.round(d.total * 100), Math.round(d.groups.reduce((s, g) => s + g.value, 0) * 100));
});

test("entries: newest first; related counts by day", () => {
  const tx = one<"entries">("Recent transactions");
  assert.ok(tx.rows.length > 0 && tx.total >= tx.rows.length);
  assert.equal(tx.related, undefined);
  const workouts = one<"entries">("Recent workouts");
  assert.ok(workouts.related && Object.keys(workouts.related).every((k) => /^\d{4}-\d{2}-\d{2}$/.test(k)));
});

test("to-dos: items with due day and time, open ones first", () => {
  const d = one<"open_items">("Today");
  assert.ok(d.items.length > 0);
  const firstDone = d.items.findIndex((i) => i.done);
  assert.ok(firstDone === -1 || d.items.slice(firstDone).every((i) => i.done));
  assert.ok(d.items.every((i) => i.due === null || /^\d{4}-\d{2}-\d{2}$/.test(i.due)));
  assert.ok(d.items.some((i) => i.time !== null));
  assert.equal(one<"item_board">("Tasks").kind, "item_board");
});

test("week bars and week days: this week's days; a streak", () => {
  const bars = one<"week_bars">("Done this week");
  assert.ok(bars.days.every((b) => b.day >= "2026-10-19" && b.day <= "2026-10-25"));
  const week = one<"week_days">("This week");
  assert.ok(week.days.every((b) => b.day >= "2026-10-19" && b.day <= "2026-10-25"));
  assert.ok(week.streak.lastDay !== null && week.streak.best >= week.streak.current);
});

test("heatmap: 52 weeks to today; top values: one best per group, highest first", () => {
  const heat = one<"heatmap">("Last 6 months");
  assert.ok(heat.days.every((b) => b.day >= "2025-10-27" && b.day <= TODAY));
  const tops = one<"top_values">("Personal bests").tops;
  assert.ok(tops.length > 0);
  assert.equal(new Set(tops.map((t) => t.group)).size, tops.length);
  assert.ok(tops.every((t, i) => i === 0 || t.value <= tops[i - 1].value));
});

test("an empty table previews as empty for every kind", () => {
  for (const spec of SPECS) {
    const tables = P.previewTables(spec, {}, TODAY);
    for (const c of spec.components) {
      const cfg = c.config as WidgetConfig;
      assert.equal(widgetIsEmpty(cfg, P.previewWidget(tables.get(cfg.collection)!, cfg, TODAY, tables)), true, c.title);
    }
  }
});

describe("as the server reads them (records.ts itemRows, groupMaxRows)", () => {
  const todo = SPECS.find((s) => s.app.slug === "todo-list")!;
  const exercise = SPECS.find((s) => s.app.slug === "exercise")!;
  const cfgOf = (spec: TemplateSpec, title: string) =>
    spec.components.find((c) => c.title === title)!.config as WidgetConfig;
  const taskRows = [
    { title: "undated", due: null, done: false },
    { title: "later", due: "2026-10-25T09:00:00+08:00", done: false },
    { title: "soon", due: "2026-10-21T14:00:00+08:00", done: false },
    { title: "blank due", due: "", done: false },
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
    const d = P.previewWidget(tasks, cfgOf(todo, "Today"), TODAY, tables);
    assert.ok(d.kind === "open_items");
    assert.deepEqual(
      d.items.map((i) => [i.title, i.due, i.time]),
      [
        ["soon", "2026-10-21", "14:00"],
        ["later", "2026-10-25", "09:00"],
        ["undated", null, null],
        ["blank due", null, null],
      ],
    );
    assert.equal(d.total, 4);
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
    assert.equal(d.total, 4);
  });

  test("top values: one group whatever its case and spaces, shown as last written", () => {
    const ex = P.previewTables(
      exercise,
      {
        workouts: [],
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
    const d = P.previewWidget(ex.get("lifts")!, cfgOf(exercise, "Personal bests"), TODAY, ex);
    assert.ok(d.kind === "top_values");
    assert.deepEqual(d.tops, [
      { group: "Squat", value: 100, day: "2026-10-02" },
      { group: "BENCH PRESS", value: 70, day: "2026-10-05" },
    ]);
  });
});
