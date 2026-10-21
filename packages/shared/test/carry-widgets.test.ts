import assert from "node:assert/strict";
import { test } from "node:test";

import { Value } from "@sinclair/typebox/value";

import { BlueprintSchema, lintBlueprint, type Blueprint } from "../src/build/blueprint";
import { carryWidgets, fitWidget, keptThresholds, widgetTitles, withoutWidgets } from "../src/build/carry-widgets";
import type { WidgetConfig } from "../src/registry/types/widget";
import { toBlueprint } from "../src/templates/spec";
import { seededSpecs } from "./seeded";

const FEATURED = ["personal-finance", "todo-list", "exercise"];

async function featured() {
  const specs = await seededSpecs();
  return FEATURED.map((slug) => specs.find((s) => s.slug === slug)!);
}

/** The base a Customise build gives the design model: the template without its widgets (and custom views). */
const baseOf = (spec: Awaited<ReturnType<typeof featured>>[number]["spec"]): Blueprint =>
  toBlueprint({ ...spec, components: withoutWidgets(spec.components).filter((c) => c.type !== "custom") });

test("each featured template's Customise base passes the blueprint schema and lint the model's answer is held to", async () => {
  for (const { slug, spec } of await featured()) {
    const base = baseOf(spec);
    const errors = [...Value.Errors(BlueprintSchema, base)].map((e) => `${e.path}: ${e.message}`);
    assert.deepEqual(errors, [], slug);
    assert.deepEqual(lintBlueprint(base), [], slug);
    assert.equal(
      base.components.some((c) => (c.type as string) === "widget"),
      false,
      slug,
    );
    assert.ok(widgetTitles(spec.components).length >= 3, slug);
  }
});

test("a model answer that keeps every table and column gets every widget back, in the template's order, in front", async () => {
  for (const { slug, spec } of await featured()) {
    const answer = baseOf(spec);
    const out = carryWidgets(answer, spec.components);
    const widgets = spec.components.filter((c) => c.type === "widget");
    assert.deepEqual(out.components.slice(0, widgets.length), widgets, slug);
    assert.deepEqual(out.components.slice(widgets.length), answer.components, slug);
  }
});

test("an answer without Exercise's duration: every widget but the heatmap, Recent workouts without its minutes", async () => {
  const { spec } = (await featured())[2];
  const answer = baseOf(spec);
  const noDuration: Blueprint = {
    ...answer,
    collections: answer.collections.map((c) =>
      c.key === "workouts" ? { ...c, fields: c.fields.filter((f) => f.key !== "duration") } : c,
    ),
  };
  const out = carryWidgets(noDuration, spec.components);
  const widgets = out.components.filter((c) => (c.type as string) === "widget");
  assert.deepEqual(
    widgets.map((c) => c.title),
    widgetTitles(spec.components).filter((t) => t !== "Last 6 months"),
  );
  const recent = widgets.find((c) => c.title === "Recent workouts")!.config as WidgetConfig;
  assert.equal(recent.trailingField, undefined);
  assert.equal(recent.titleField, "name");
});

test("a widget on a dropped table, or whose field changed type, is left out; a gone related table is dropped from it", async () => {
  const { spec } = (await featured())[2];
  const answer = baseOf(spec);
  const noLifts: Blueprint = { ...answer, collections: answer.collections.filter((c) => c.key !== "lifts") };
  const kept = carryWidgets(noLifts, spec.components).components.filter((c) => (c.type as string) === "widget");
  assert.equal(
    kept.some((c) => c.title === "Personal bests"),
    false,
  );
  const recent = kept.find((c) => c.title === "Recent workouts")!.config as WidgetConfig;
  assert.equal(recent.related, undefined);
  // Duration turned into text: the heatmap cannot sum it.
  const textDuration: Blueprint = {
    ...answer,
    collections: answer.collections.map((c) =>
      c.key === "workouts"
        ? {
            ...c,
            fields: c.fields.map((f) => (f.key === "duration" ? { ...f, type: "text" as const, options: {} } : f)),
          }
        : c,
    ),
  };
  const heat = spec.components.find((c) => c.title === "Last 6 months")!;
  assert.equal(fitWidget(heat, textDuration), null);
});

const cfgOf = (bp: Blueprint, title: string) => bp.components.find((c) => c.title === title)!.config as WidgetConfig;

test("keptThresholds lists every kept card, with the limit or goal it holds now and its period", async () => {
  const [finance, , exercise] = await featured();
  assert.deepEqual(keptThresholds(finance.spec.components).slice(0, 2), [
    { title: "Spent this month", limit: 3000, period: "month" },
    { title: "Last 7 days", limit: 3000, period: "month" },
  ]);
  assert.deepEqual(keptThresholds(exercise.spec.components)[0], { title: "This week", goal: 4, period: "week" });
  assert.deepEqual(keptThresholds(exercise.spec.components)[1], { title: "Last 6 months" });
});

test("the reply's numbers reach the kept widgets: a limit on one sets the budget both Finance cards share", async () => {
  const [finance, , exercise] = await featured();
  const f = carryWidgets(baseOf(finance.spec), finance.spec.components, [{ title: "Spent this month", limit: 4000 }]);
  assert.equal(cfgOf(f, "Spent this month").limit, 4000);
  assert.equal(cfgOf(f, "Last 7 days").limit, 4000);
  const e = carryWidgets(baseOf(exercise.spec), exercise.spec.components, [{ title: "This week", goal: 5 }]);
  assert.equal(cfgOf(e, "This week").goal, 5);
  // None given, an unknown title, or a number for a threshold the card has not got: the template's own.
  const none = carryWidgets(baseOf(finance.spec), finance.spec.components);
  assert.equal(cfgOf(none, "Spent this month").limit, 3000);
  const odd = carryWidgets(baseOf(finance.spec), finance.spec.components, [
    { title: "Nope", limit: 9 },
    { title: "By category", limit: 9 },
    { title: "Spent this month", goal: 9 },
  ]);
  assert.deepEqual(
    [cfgOf(odd, "Spent this month").limit, cfgOf(odd, "Last 7 days").limit, cfgOf(odd, "By category").limit],
    [3000, 3000, undefined],
  );
  assert.equal(cfgOf(odd, "Spent this month").goal, undefined);
});

test("a builder card the model added for a kept budget or goal on the same table is dropped; others stay", async () => {
  const [finance, , exercise] = await featured();
  const answer = baseOf(finance.spec);
  const burndown = {
    type: "burndown",
    version: 1,
    title: "Monthly budget",
    config: { collection: "expenses", budget: 4000 },
  };
  const ceiling = {
    type: "goal",
    version: 1,
    title: "Today's ceiling",
    config: { collection: "expenses", target: 130, direction: "down" },
  };
  const withExtras = { ...answer, components: [...answer.components, burndown, ceiling] } as Blueprint;
  const out = carryWidgets(withExtras, finance.spec.components, [{ title: "Spent this month", limit: 4000 }]);
  assert.equal(
    out.components.some((c) => c.title === "Monthly budget" || c.title === "Today's ceiling"),
    false,
  );
  // Without kept widgets on that table nothing is dropped.
  assert.equal(carryWidgets(withExtras, []).components.length, withExtras.components.length);
  // Exercise: a goal "up" on workouts repeats "This week"'s goal; one on lifts does not.
  const ex = baseOf(exercise.spec);
  const weekly = { type: "goal", version: 1, title: "Workouts a week", config: { collection: "workouts", target: 5 } };
  const lifts = { type: "goal", version: 1, title: "Lifts a week", config: { collection: "lifts", target: 20 } };
  const exOut = carryWidgets(
    { ...ex, components: [...ex.components, weekly, lifts] } as Blueprint,
    exercise.spec.components,
  );
  assert.deepEqual(
    exOut.components.filter((c) => c.type === "goal").map((c) => c.title),
    ["Lifts a week"],
  );
});
