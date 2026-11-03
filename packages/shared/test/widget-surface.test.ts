import assert from "node:assert/strict";
import { test } from "node:test";

import { WIDGET_KINDS, type WidgetConfig } from "../src/registry/types/widget";
import { homeWidgets, surfaceOf } from "../src/widgets/surface";
import { seededSpecs } from "./seeded";
import { EXERCISE, FINANCE, TODO } from "./widget-fixtures";

const cfgOf = (list: typeof FINANCE, title: string) => list.find((c) => c.title === title)!.config as WidgetConfig;

test("every kind has defaults on both surfaces", () => {
  for (const kind of WIDGET_KINDS) {
    const cfg = { collection: "x", kind, home: { order: 1 } } as WidgetConfig;
    assert.ok(surfaceOf(cfg, "home"), kind);
    assert.ok(surfaceOf(cfg, "page"), kind);
  }
});

test("defaults per kind, the config's keys over them, home's order left out", () => {
  const bars = { collection: "x", kind: "daily_bars", home: { order: 2 } } as WidgetConfig;
  assert.deepEqual(surfaceOf(bars, "home"), { valueLabels: "today", height: 72 });
  assert.deepEqual(surfaceOf(bars, "page"), { valueLabels: "all", height: 120 });
  assert.deepEqual(surfaceOf({ ...bars, home: { order: 2, height: 80 } }, "home"), {
    valueLabels: "today",
    height: 80,
  });
  assert.deepEqual(surfaceOf({ collection: "x", kind: "total" }, "page"), {
    caption: ["of_limit", "left", "days_left"],
  });
  assert.deepEqual(surfaceOf({ collection: "x", kind: "heatmap" }, "page"), { weeks: 12, gap: 3, scale: true });
  assert.deepEqual(surfaceOf({ collection: "x", kind: "item_board" }, "page"), { rows: 50, bare: true });
  assert.deepEqual(surfaceOf({ collection: "x", kind: "week_bars", home: { order: 1 } }, "home"), {
    layout: "inline",
    valueLabels: "none",
    height: 28,
  });
});

test("null where it is not drawn: no home, page false", () => {
  assert.equal(surfaceOf({ collection: "x", kind: "total" }, "home"), null);
  assert.equal(surfaceOf(cfgOf(TODO, "Today"), "page"), null);
  assert.deepEqual(surfaceOf(cfgOf(TODO, "Today"), "home"), { rows: 3, unit: " left" });
});

test("the templates' surfaces", () => {
  // Expenses' month total is Home's alone, with the bar and no line under it.
  assert.equal(surfaceOf(cfgOf(FINANCE, "Spent this month"), "page"), null);
  assert.deepEqual(surfaceOf(cfgOf(FINANCE, "Spent this month"), "home"), { caption: [] });
  assert.deepEqual(surfaceOf({ ...cfgOf(EXERCISE, "Heaviest set"), home: { order: 2, weeks: 12 } }, "home"), { weeks: 12, height: 56 });
  assert.equal(surfaceOf(cfgOf(EXERCISE, "Heaviest set"), "home"), null);
  assert.deepEqual(surfaceOf(cfgOf(EXERCISE, "Cost per visit"), "home"), surfaceOf({ collection: "lifts", kind: "cost_per_use", cost: 200, currency: "MYR", period: "month", home: { order: 2 } }, "home"));
  assert.deepEqual(surfaceOf(cfgOf(EXERCISE, "Heaviest set"), "page"), { weeks: 12, height: 120 });
  assert.deepEqual(surfaceOf(cfgOf(EXERCISE, "This month"), "page"), { weeks: 12, gap: 3, scale: true });
  assert.equal(surfaceOf(cfgOf(EXERCISE, "This month"), "home"), null);
  assert.deepEqual(surfaceOf(cfgOf(TODO, "Putting off"), "page"), { rows: 3 });
});

test("homeWidgets: the widgets with home, by order, other types left out", () => {
  const comps = [
    { id: "a", type: "summary_card", title: "Spent", config: { collection: "x" } },
    ...[...TODO].reverse().map((c, i) => ({ id: `t${i}`, ...c })),
  ];
  assert.deepEqual(
    homeWidgets(comps).map((c) => c.title),
    ["Today", "Done this week"],
  );
  assert.deepEqual(
    homeWidgets(FINANCE).map((c) => c.title),
    ["Spent this month", "Where it goes"],
  );
  assert.deepEqual(
    homeWidgets(EXERCISE).map((c) => c.title),
    ["This week", "Cost per visit"],
  );
  assert.deepEqual(homeWidgets([{ type: "summary_card", config: {} }]), []);
});

test("a seeded template's to-do widgets on one table tick the same way: each names the done flag and when it was done", async () => {
  // Home's band ticks through the "Today" card's rule, the page through the board's: if only one wrote when, a to-do
  // ticked on Home would never count in "Done this week".
  for (const { slug, spec } of await seededSpecs()) {
    const rules = new Map<string, string>();
    for (const c of spec.components) {
      const cfg = c.config as Partial<WidgetConfig>;
      if (c.type !== "widget" || !cfg.doneField || !cfg.collection) continue;
      const rule = `${cfg.doneField}/${cfg.doneAtField ?? ""}`;
      const seen = rules.get(cfg.collection);
      assert.ok(
        seen == null || seen === rule,
        `${slug} ${c.title}: ${rule}, another widget on ${cfg.collection} has ${seen}`,
      );
      rules.set(cfg.collection, rule);
    }
  }
});
