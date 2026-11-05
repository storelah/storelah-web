import assert from "node:assert/strict";
import { test } from "node:test";

import { Value } from "@sinclair/typebox/value";

import { flagRule } from "../src/records/mark-done";
import { planFieldRemoval } from "../src/registry/dependents";
import type { LintCollection } from "../src/registry/module";
import { widget, WidgetV1, type WidgetConfig } from "../src/registry/types/widget";
import { seededSpecs } from "./seeded";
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

test("removing a field a widget only reads when there keeps the widget without it (the seeded templates)", async () => {
  const specs = await seededSpecs();
  const refs = (slug: string) =>
    specs
      .find((s) => s.slug === slug)!
      .spec.components.map((c, i) => ({
        id: `c${i}`,
        type: c.type,
        title: c.title,
        config: c.config as Record<string, unknown>,
      }));
  // The widgets only (the template's table and form drop the column on their own).
  const titles = (list: { title: string; type: string }[]) =>
    list.filter((c) => c.type === "widget").map((c) => c.title);
  const widgetUpdates = (plan: ReturnType<typeof planFieldRemoval>) =>
    plan.update.filter((u) => u.component.type === "widget");

  // To-do: deleting "Done at" takes "Done this week" (it buckets by it), and keeps the lists without doneAtField.
  const todo = planFieldRemoval(refs("todo-list"), "tasks", "done_at", []);
  assert.deepEqual(titles(todo.remove), ["Done this week"]);
  assert.deepEqual(titles(todo.update.map((u) => u.component)).sort(), ["Putting off", "Tasks", "Today"]);
  for (const u of widgetUpdates(todo)) assert.equal((u.config as WidgetConfig).doneAtField, undefined);
  // Their tick still works: the done flag alone.
  for (const u of widgetUpdates(todo))
    assert.deepEqual(flagRule(u.config as WidgetConfig), { field: "done", value: true, label: "Done" });

  // Gym: deleting "Reps" keeps the heaviest set without its "× 8"; deleting "Weight" takes it (it is what it measures).
  const reps = planFieldRemoval(refs("exercise"), "lifts", "reps", []);
  assert.deepEqual(titles(reps.remove), []);
  assert.deepEqual(titles(reps.update.map((u) => u.component)), ["Heaviest set"]);
  const heaviest = widgetUpdates(reps)[0].config as WidgetConfig;
  assert.equal(heaviest.detailField, undefined);
  assert.equal(heaviest.field, "weight");
  assert.deepEqual(titles(planFieldRemoval(refs("exercise"), "lifts", "weight", []).remove), ["Heaviest set"]);
  // Deleting "Sets" takes the two cards that sum them.
  assert.deepEqual(titles(planFieldRemoval(refs("exercise"), "lifts", "sets", []).remove), ["Muscle groups", "This month"]);
});

test("removing a field a kind requires, or its measured field or date, takes the widget", () => {
  const board: WidgetConfig = {
    collection: "tasks",
    kind: "item_board",
    titleField: "title",
    dueField: "due",
    doneField: "done",
    doneAtField: "done_at",
  };
  for (const key of ["title", "due", "done"]) assert.equal(widget.onFieldRemoved(board, key, []), "remove");
  const share: WidgetConfig = {
    collection: "expenses",
    kind: "group_share",
    aggregate: "sum",
    field: "amount",
    groupBy: "category",
  };
  assert.equal(widget.onFieldRemoved(share, "category", []), "remove");
  assert.equal(widget.onFieldRemoved(share, "amount", []), "remove");
  const bars: WidgetConfig = { collection: "tasks", kind: "week_bars", aggregate: "count", dateField: "done_at" };
  assert.equal(widget.onFieldRemoved(bars, "done_at", []), "remove");
  assert.equal(widget.onFieldRemoved(bars, "title", []), "keep");
});

test("removing the table's last date takes the dated widgets that bucket by it without a dateField, as Customise does", () => {
  for (const [spec, table] of [
    [SPECS.find((sp) => sp.collections.some((c) => c.key === "expenses"))!, expenses],
    [SPECS.find((sp) => sp.collections.some((c) => c.key === "lifts"))!, lifts],
  ] as const) {
    const comps = spec.components.map((c, i) => ({ id: String(i), type: c.type, title: c.title, config: c.config as Record<string, unknown> }));
    const remaining = table.fields.filter((f) => f.key !== "date");
    const plan = planFieldRemoval(comps, table.key, "date", remaining, "date");
    const after = new Map(tables).set(table.key, { ...table, fields: remaining });
    // Nothing kept fails its lint for good ("Nothing yet" forever): a dated widget goes, the rest stay.
    for (const c of comps.filter((c) => c.config.collection === table.key)) {
      const gone = plan.remove.includes(c);
      const cfg = (plan.update.find((u) => u.component === c)?.config ?? c.config) as WidgetConfig;
      if (!gone) assert.deepEqual(widget.lint(cfg, after.get(table.key)!), [], `${c.title} kept but failing`);
    }
    assert.ok(plan.remove.length > 0, `${table.key}: some dated widget goes`);
  }
});

test("a dated widget without a dateField stays while another date is left, or when the column removed is not a date", () => {
  const total: WidgetConfig = { collection: "tasks", kind: "total", aggregate: "count" };
  // tasks keeps "due" and "done_at" (datetimes) when one goes.
  assert.equal(widget.onFieldRemoved(total, "due", [], { removed: "datetime", remaining: ["text", "boolean", "datetime"] }), "keep");
  assert.equal(widget.onFieldRemoved(total, "due", [], { removed: "datetime", remaining: ["text", "boolean"] }), "remove");
  assert.equal(widget.onFieldRemoved(total, "title", [], { removed: "text", remaining: ["boolean"] }), "keep");
  // Without the types (a caller that only knows keys) it is left to the lint, as before.
  assert.equal(widget.onFieldRemoved(total, "due", []), "keep");
  // A kind that does not bucket by day keeps.
  const list: WidgetConfig = { collection: "tasks", kind: "open_items", titleField: "title", dueField: "due", doneField: "done" };
  assert.equal(widget.onFieldRemoved(list, "done_at", [], { removed: "datetime", remaining: ["text", "boolean"] }), "keep");
});

test("a join by the related table's own date is dropped once that table has no date left (Schema tab)", () => {
  const recent: WidgetConfig = {
    collection: "workouts",
    kind: "entries",
    titleField: "name",
    related: { collection: "lifts", label: "exercises" },
  };
  const remaining = lifts.fields.filter((f) => f.key !== "date");
  const plan = planFieldRemoval([{ id: "r", type: "widget", title: "Recent workouts", config: recent }], "lifts", "date", remaining, "date");
  assert.equal(plan.remove.length, 0);
  assert.equal(plan.update.length, 1);
  const updated = plan.update[0].config as WidgetConfig;
  assert.equal(updated.related, undefined);
  assert.equal(updated.titleField, "name");
  assert.deepEqual(widget.lintRelated(updated, new Map(tables).set("lifts", { ...lifts, fields: remaining })), []);
  // Another date left, a column that is not a date, or no types known: the join stays.
  const types = (removed: string, rest: string[]) => ({ removed, remaining: rest });
  assert.equal(widget.onRelatedFieldRemoved(recent, "lifts", "date", types("date", ["text", "datetime"])), "keep");
  assert.equal(widget.onRelatedFieldRemoved(recent, "lifts", "exercise", types("text", ["number"])), "keep");
  assert.equal(widget.onRelatedFieldRemoved(recent, "lifts", "date"), "keep");
  // A named related.dateField goes with its own column, as before.
  const named: WidgetConfig = { ...recent, related: { collection: "lifts", dateField: "date", label: "exercises" } };
  assert.equal(
    (widget.onRelatedFieldRemoved(named, "lifts", "date") as { update: WidgetConfig }).update.related,
    undefined,
  );
});

test("aggregate max only where a real max is read (total, top_values), never on the day-bucket kinds", () => {
  const lint = (c: Partial<WidgetConfig>) => widget.lint({ collection: "workouts", ...c } as WidgetConfig, workouts);
  for (const kind of ["daily_bars", "week_bars", "week_days", "heatmap"] as const) {
    assert.ok(
      lint({ kind, aggregate: "max", field: "duration" }).includes(
        `${kind} sums or counts each day: aggregate max does not fit`,
      ),
      kind,
    );
    assert.deepEqual(lint({ kind, aggregate: "sum", field: "duration" }), [], kind);
  }
  assert.deepEqual(lint({ kind: "total", aggregate: "max", field: "duration" }), []);
});

test("progress: a group to draw a line for, and a detail beside a max only", () => {
  const line: WidgetConfig = { collection: "lifts", kind: "progress", groupBy: "exercise", aggregate: "max", field: "weight", detailField: "reps" };
  assert.deepEqual(lint(line), []);
  assert.ok(lint({ ...line, groupBy: undefined }).includes("progress needs groupBy"));
  assert.ok(lint({ ...line, detailField: "exercise" }).some((e) => e.startsWith("detailField must be a number or currency field")));
  assert.ok(lint({ ...line, aggregate: "sum" }).includes("detailField is the value beside a week's max: it needs aggregate max"));
  assert.deepEqual(lint({ ...line, aggregate: "count", field: undefined, detailField: undefined }), []);
  assert.ok(
    lint({ collection: "lifts", kind: "top_values", groupBy: "exercise", aggregate: "max", field: "weight", detailField: "reps" }).includes(
      "detailField is only read by a progress widget",
    ),
  );
  // Its group and its measured field take it; the detail goes on its own.
  assert.equal(widget.onFieldRemoved(line, "exercise", []), "remove");
  assert.equal(widget.onFieldRemoved(line, "weight", []), "remove");
  const { detailField: _d, ...withoutReps } = line;
  void _d;
  assert.deepEqual(widget.onFieldRemoved(line, "reps", []), { update: withoutReps });
});

test("cost_per_use: a cost above 0 over a week or a month, on a dated table", () => {
  const cost: WidgetConfig = { collection: "lifts", kind: "cost_per_use", cost: 200, currency: "MYR", period: "month", dayLabel: "visits" };
  assert.deepEqual(lint(cost), []);
  assert.deepEqual(lint({ collection: "lifts", kind: "cost_per_use" }), ["cost_per_use needs cost"]);
  assert.ok(lint({ ...cost, cost: 0 }).includes("cost must be above 0"));
  assert.ok(lint({ ...cost, period: "today" }).includes("cost_per_use divides a week's or a month's cost: period week or month"));
  assert.equal(Value.Check(WidgetV1, { ...cost, currency: "ringgit" }), false);
  const plain: LintCollection = { fields: [{ key: "n", type: "number" }] };
  assert.ok(widget.lint({ ...cost, collection: "p" }, plain).some((e) => e.includes("date or datetime field")));
  for (const key of ["cost", "currency", "dayLabel"] as const) {
    assert.ok(
      lint({ collection: "expenses", kind: "total", aggregate: "count", [key]: cost[key] }).includes(`${key} is only read by a cost_per_use widget`),
      key,
    );
  }
});

test("group_share's rank and last entry, a to-do list's waiting days: only on the kinds that read them", () => {
  const share: WidgetConfig = { collection: "expenses", kind: "group_share", groupBy: "item", aggregate: "sum", field: "amount", rank: "count", lastEntry: true };
  assert.deepEqual(lint(share), []);
  assert.ok(lint({ collection: "expenses", kind: "total", aggregate: "count", rank: "count" }).includes("rank is only read by a group_share widget"));
  assert.ok(lint({ collection: "expenses", kind: "total", aggregate: "count", lastEntry: true }).includes("lastEntry is only read by a group_share widget"));
  const waiting: WidgetConfig = { collection: "tasks", kind: "open_items", titleField: "title", dueField: "due", doneField: "done", waitingDays: 7 };
  assert.deepEqual(lint(waiting), []);
  assert.deepEqual(lint({ ...waiting, waitingDays: undefined, period: "today" }), []);
  assert.ok(lint({ ...waiting, kind: "item_board" }).includes("waitingDays is only read by an open_items widget"));
});

test("a weekly streak needs a goal a week can reach; a heatmap's period is its calendar month, with no trend", () => {
  const week: WidgetConfig = { collection: "lifts", kind: "week_days", aggregate: "count", goal: 4, status: "week_streak" };
  assert.deepEqual(lint(week), []);
  assert.ok(lint({ ...week, goal: undefined }).includes("status week_streak needs a goal of 1 to 7 days"));
  assert.ok(lint({ ...week, goal: 8 }).includes("status week_streak needs a goal of 1 to 7 days"));
  assert.ok(lint({ collection: "expenses", kind: "total", aggregate: "count", status: "week_streak", goal: 4 }).includes("status week_streak does not fit a total widget"));
  const month: WidgetConfig = { collection: "lifts", kind: "heatmap", aggregate: "sum", field: "sets", period: "month" };
  assert.deepEqual(lint(month), []);
  assert.ok(lint({ ...month, period: "week" }).includes("a heatmap draws a calendar month: period month, not week"));
  assert.ok(lint({ ...month, compare: "previous", status: "trend" }).includes("a heatmap over the month has no trend: leave status out"));
});
