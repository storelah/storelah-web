// A heatmap counting several tables (`also`): its rules, what removing a field it reads does, the merge of cells, the
// template preview, and the seeded Gym template that uses it (Workouts and Runs as exercise per day).
import assert from "node:assert/strict";
import { test } from "node:test";

import type { DayBucket, WeekdayHourBucket } from "../src/records/component-data";
import { planFieldRemoval } from "../src/registry/dependents";
import { lintComponent, type RuleCollection } from "../src/registry/rules";
import { mergeHeatmapData } from "../src/render/heatmap";
import { previewOverview } from "../src/templates/preview-overview";
import { sampleRecords } from "../src/templates/sample";
import type { TemplateSpec } from "../src/templates/spec";
import { seededSpecs } from "./seeded";

const TODAY = "2026-10-15";

const collections = new Map<string, RuleCollection>([
  [
    "workouts",
    {
      key: "workouts",
      fields: [
        { key: "date", type: "date", options: {} },
        { key: "duration", type: "number", options: {} },
      ],
    },
  ],
  [
    "runs",
    {
      key: "runs",
      fields: [
        { key: "date", type: "date", options: {} },
        { key: "distance", type: "number", options: {} },
      ],
    },
  ],
  ["swims", { key: "swims", fields: [{ key: "at", type: "datetime", options: {} }] }],
]);
const heatmap = (config: Record<string, unknown>) => ({
  type: "heatmap",
  version: 1,
  config: { collection: "workouts", layout: "year", dateField: "date", aggregate: "count", ...config },
});
const lint = (config: Record<string, unknown>) => lintComponent(heatmap(config), collections, "c");

test("a heatmap may count more collections, each by a date field of its own", () => {
  assert.deepEqual(lint({}), []);
  assert.deepEqual(lint({ also: [{ collection: "runs", dateField: "date" }] }), []);
  assert.deepEqual(
    lint({
      also: [
        { collection: "runs", dateField: "date" },
        { collection: "swims", dateField: "at" },
      ],
    }),
    [],
  );
});

test("also is checked against the app's other collections", () => {
  assert.deepEqual(lint({ also: [{ collection: "rides", dateField: "date" }] }), [
    "c: also[0]: unknown collection rides",
  ]);
  assert.deepEqual(lint({ also: [{ collection: "runs", dateField: "when" }] }), [
    "c: also[0].dateField references unknown field when",
  ]);
  assert.deepEqual(lint({ also: [{ collection: "runs", dateField: "distance" }] }), [
    "c: also[0].dateField must be a date or datetime field (distance is number)",
  ]);
  assert.deepEqual(lint({ also: [{ collection: "workouts", dateField: "date" }] }), [
    "c: also[0]: collection workouts is counted twice",
  ]);
  assert.deepEqual(
    lint({ layout: "weekday_hour", dateField: "date", also: [{ collection: "swims", dateField: "at" }] }).length,
    1,
    "the main date field still needs an hour",
  );
  assert.deepEqual(
    lintComponent(
      heatmap({
        collection: "swims",
        layout: "weekday_hour",
        dateField: "at",
        also: [{ collection: "runs", dateField: "date" }],
      }),
      collections,
      "c",
    ),
    ["c: also[0].dateField must be a datetime field for layout weekday_hour (a date has no hour) (date is date)"],
  );
  assert.deepEqual(lint({ aggregate: "sum", field: "duration", also: [{ collection: "runs", dateField: "date" }] }), [
    "c: also counts entries of more collections: aggregate must be count",
  ]);
});

test("removing a date field another collection's heatmap counts drops that collection, never the card", () => {
  const two = {
    id: "h",
    type: "heatmap",
    title: "Exercise",
    config: heatmap({
      also: [
        { collection: "runs", dateField: "date" },
        { collection: "swims", dateField: "at" },
      ],
    }).config,
  };
  const plan = planFieldRemoval([two], "runs", "date", ["distance"]);
  assert.deepEqual(plan.remove, []);
  assert.deepEqual(
    plan.update.map((u) => u.config.also),
    [[{ collection: "swims", dateField: "at" }]],
  );

  const one = { ...two, config: heatmap({ also: [{ collection: "runs", dateField: "date" }] }).config };
  const [update] = planFieldRemoval([one], "runs", "date", ["distance"]).update;
  assert.ok(!("also" in update.config), "the last one goes with its key");
  assert.deepEqual(
    planFieldRemoval([one], "runs", "distance", ["date"]),
    { remove: [], update: [] },
    "a field it does not read changes nothing",
  );
  assert.deepEqual(
    planFieldRemoval([one], "workouts", "date", ["duration"]).remove.map((c) => c.id),
    ["h"],
    "its own date field still removes it",
  );
});

test("cells from several collections add up per day and per weekday hour", () => {
  const d = (day: string, n: number): DayBucket => ({ day, count: n, value: n });
  const h = (weekday: number, hour: number, n: number): WeekdayHourBucket => ({ weekday, hour, count: n, value: n });
  assert.deepEqual(
    mergeHeatmapData([
      { days: [d("2026-10-02", 1), d("2026-10-01", 2)], cells: [] },
      { days: [d("2026-10-01", 1)], cells: [] },
    ]).days,
    [d("2026-10-01", 3), d("2026-10-02", 1)],
  );
  assert.deepEqual(
    mergeHeatmapData([
      { days: [], cells: [h(2, 7, 1)] },
      { days: [], cells: [h(1, 18, 2), h(2, 7, 1)] },
    ]).cells,
    [h(1, 18, 2), h(2, 7, 2)],
  );
  const alone = { days: [d("2026-10-01", 1)], cells: [] };
  assert.equal(mergeHeatmapData([alone]), alone, "one collection comes back as it was");
});

test("the seeded Gym template has separate Workouts and Runs tables, and one heatmap of exercise per day over both", async () => {
  const gym = (await seededSpecs()).find((s) => s.slug === "gym-dashboard");
  assert.ok(gym, "the Gym template is seeded");
  const spec: TemplateSpec = gym.spec;
  assert.equal(spec.app.name, "Gym");
  assert.deepEqual(
    spec.collections.map((c) => [c.key, c.fields.map((f) => f.key)]),
    [
      ["workouts", ["date", "workout", "duration", "exercises", "gym", "note"]],
      ["runs", ["date", "distance", "duration", "where", "note"]],
    ],
  );
  const runs = spec.collections.find((c) => c.key === "runs")!;
  assert.equal(runs.fields.find((f) => f.key === "distance")?.options.unit, "km");
  // Where the run was is its main detail: a place field, not a note.
  assert.equal(runs.fields.find((f) => f.key === "where")?.type, "location");
  assert.equal(spec.collections[0].fields.find((f) => f.key === "gym")?.type, "location");
  // What the router reads to tell them apart: each table says what it is, with a spoken example, and what it is not.
  assert.match(runs.description, /five K/);
  assert.match(spec.collections[0].description, /leg day/);
  assert.match(spec.collections[0].description, /Not a run/);
  assert.match(runs.description, /Not a gym session/);

  const cards = previewOverview(spec, TODAY);
  const heat = cards.find((c) => c.comp.type === "heatmap");
  assert.equal(heat?.comp.title, "Exercise per day");
  assert.deepEqual((heat?.comp.config as { also?: unknown }).also, [{ collection: "runs", dateField: "date" }]);
  assert.ok(heat?.result.ok);
  // Every sample entry of both tables in the last year is counted on its day.
  const records = sampleRecords(spec, TODAY);
  const expected = new Map<string, number>();
  for (const row of [...records.workouts, ...records.runs])
    expected.set(String(row.date), (expected.get(String(row.date)) ?? 0) + 1);
  const days = (heat.result.data as { days: DayBucket[] }).days;
  assert.deepEqual(new Map(days.map((b) => [b.day, b.count])), expected);
  // This week's figures open the page (Home's glance shows the first ones).
  assert.deepEqual(
    spec.components.slice(0, 3).map((c) => [c.type, c.title]),
    [
      ["summary_card", "Km this week"],
      ["summary_card", "Runs this week"],
      ["goal", "Gym sessions this week"],
    ],
  );
});
