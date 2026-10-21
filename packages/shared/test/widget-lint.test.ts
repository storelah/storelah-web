import assert from "node:assert/strict";
import { test } from "node:test";

import { Value } from "@sinclair/typebox/value";

import type { LintCollection } from "../src/registry/module";
import { widget, WidgetV1, type WidgetConfig } from "../src/registry/types/widget";
import { expenses, lifts, SPECS, tasks, workouts } from "./widget-fixtures";

const tables = new Map<string, LintCollection>([expenses, tasks, workouts, lifts].map((c) => [c.key, c]));
const lint = (cfg: WidgetConfig) => [
  ...widget.lint(cfg, tables.get(cfg.collection)!),
  ...widget.lintRelated(cfg, tables),
];

test("the three templates' widgets validate and lint clean", () => {
  for (const spec of SPECS) {
    for (const c of spec.components) {
      assert.ok(
        Value.Check(WidgetV1, c.config),
        `${spec.app.slug} ${c.title}: ${[...Value.Errors(WidgetV1, c.config)].map((e) => `${e.path} ${e.message}`).join("; ")}`,
      );
      assert.deepEqual(lint(c.config as WidgetConfig), [], `${spec.app.slug} ${c.title}`);
    }
  }
});

test("required keys per kind", () => {
  assert.deepEqual(lint({ collection: "expenses", kind: "total" }), ["total needs aggregate"]);
  assert.ok(
    lint({ collection: "expenses", kind: "group_share", aggregate: "count" }).includes("group_share needs groupBy"),
  );
  assert.deepEqual(lint({ collection: "expenses", kind: "entries" }), ["entries needs titleField"]);
  const todo = lint({ collection: "tasks", kind: "open_items" });
  for (const key of ["titleField", "dueField", "doneField"]) assert.ok(todo.includes(`open_items needs ${key}`), key);
  const tops = lint({ collection: "lifts", kind: "top_values", groupBy: "exercise", aggregate: "count" });
  assert.ok(tops.includes("top_values needs field"));
  assert.ok(tops.includes("top_values needs aggregate max"));
  assert.ok(
    lint({ collection: "expenses", kind: "total", aggregate: "sum" }).includes(
      "field is required unless aggregate is count",
    ),
  );
});

test("field types", () => {
  assert.ok(
    lint({ collection: "expenses", kind: "total", aggregate: "sum", field: "item" }).some((e) =>
      e.includes("number or currency"),
    ),
  );
  assert.ok(
    lint({ collection: "expenses", kind: "total", aggregate: "sum", field: "nope" }).some((e) =>
      e.includes("unknown field nope"),
    ),
  );
  assert.ok(
    lint({ collection: "tasks", kind: "open_items", titleField: "title", dueField: "note", doneField: "done" }).some(
      (e) => e.startsWith("dueField must be"),
    ),
  );
  assert.ok(
    lint({ collection: "tasks", kind: "open_items", titleField: "title", dueField: "due", doneField: "title" }).some(
      (e) => e.startsWith("doneField must be a boolean"),
    ),
  );
  assert.ok(
    lint({ collection: "tasks", kind: "week_bars", aggregate: "count", dateField: "title" }).some((e) =>
      e.startsWith("dateField must be"),
    ),
  );
  assert.ok(
    lint({ collection: "expenses", kind: "group_share", aggregate: "count", groupBy: "amount" }).some((e) =>
      e.startsWith("groupBy must be"),
    ),
  );
  assert.ok(
    lint({ collection: "expenses", kind: "entries", titleField: "item", metaFields: ["category", "gone"] }).some((e) =>
      e.includes("metaFields[1]"),
    ),
  );
  assert.ok(
    lint({
      collection: "expenses",
      kind: "entries",
      titleField: "item",
      metaFields: ["category", "category"],
    }).includes("metaFields lists a field twice"),
  );
});

test("limit and goal above 0, status that fits the kind", () => {
  assert.ok(
    lint({ collection: "expenses", kind: "total", aggregate: "count", limit: 0 }).includes("limit must be above 0"),
  );
  assert.ok(
    lint({ collection: "workouts", kind: "week_days", aggregate: "count", goal: -1 }).includes("goal must be above 0"),
  );
  assert.ok(
    lint({ collection: "expenses", kind: "total", aggregate: "count", status: "trend" }).includes(
      "status trend needs compare previous",
    ),
  );
  assert.ok(
    lint({ collection: "expenses", kind: "daily_bars", aggregate: "count", status: "per_day_limit" }).includes(
      "status per_day_limit needs a limit",
    ),
  );
  assert.ok(
    lint({ collection: "expenses", kind: "total", aggregate: "count", status: "streak" }).includes(
      "status streak does not fit a total widget",
    ),
  );
});

test("a dated kind needs a date to bucket by", () => {
  const plain: LintCollection = { fields: [{ key: "n", type: "number" }] };
  assert.ok(
    widget
      .lint({ collection: "p", kind: "daily_bars", aggregate: "count" }, plain)
      .some((e) => e.includes("date or datetime field")),
  );
  assert.deepEqual(widget.lint({ collection: "p", kind: "entries", titleField: "n" }, plain), []);
});

test("related: a known other collection with a date to join by", () => {
  const base = { collection: "workouts", kind: "entries", titleField: "name" } as const;
  assert.deepEqual(widget.lintRelated({ ...base, related: { collection: "nope", label: "x" } }, tables), [
    "related: unknown collection nope",
  ]);
  assert.deepEqual(widget.lintRelated({ ...base, related: { collection: "workouts", label: "x" } }, tables), [
    "related.collection is the widget's own collection workouts",
  ]);
  assert.ok(
    widget
      .lintRelated({ ...base, related: { collection: "lifts", dateField: "exercise", label: "x" } }, tables)[0]
      .startsWith("related.dateField must be"),
  );
  assert.deepEqual(
    widget.lintRelated({ ...base, related: { collection: "lifts", dateField: "date", label: "x" } }, tables),
    [],
  );
  assert.ok(
    lint({
      collection: "expenses",
      kind: "total",
      aggregate: "count",
      related: { collection: "lifts", label: "x" },
    }).includes("related is only read by an entries widget"),
  );
});

test("removing fields", () => {
  const entries: WidgetConfig = {
    collection: "workouts",
    kind: "entries",
    titleField: "name",
    metaFields: ["muscle_group"],
    related: { collection: "lifts", dateField: "date", label: "exercises" },
  };
  assert.equal(widget.onFieldRemoved(entries, "name", []), "remove");
  assert.deepEqual(widget.onFieldRemoved(entries, "muscle_group", []), { update: { ...entries, metaFields: [] } });
  assert.equal(widget.onFieldRemoved(entries, "note", []), "keep");
  const { related: _r, ...without } = entries;
  void _r;
  assert.deepEqual(widget.onRelatedFieldRemoved(entries, "lifts", "date"), { update: without });
  assert.equal(widget.onRelatedFieldRemoved(entries, "lifts", "weight"), "keep");
  assert.equal(widget.onRelatedFieldRemoved(entries, "expenses", "date"), "keep");
});

test("a heatmap with a trend spans 26 weeks at most on either surface", () => {
  const heat = (home: number, page: number): WidgetConfig => ({
    collection: "workouts",
    kind: "heatmap",
    aggregate: "sum",
    field: "duration",
    compare: "previous",
    status: "trend",
    home: { order: 2, weeks: home },
    page: { weeks: page },
  });
  assert.deepEqual(lint(heat(26, 12)), []);
  assert.deepEqual(lint(heat(30, 12)), ["a heatmap with a trend spans 26 weeks at most (home: 30)"]);
  assert.deepEqual(lint(heat(26, 40)), ["a heatmap with a trend spans 26 weeks at most (page: 40)"]);
  assert.deepEqual(lint({ ...heat(40, 40), status: undefined, compare: undefined }), []);
});
