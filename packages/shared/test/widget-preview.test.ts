import assert from "node:assert/strict";
import { test } from "node:test";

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
