import assert from "node:assert/strict";
import { test } from "node:test";

import { Value } from "@sinclair/typebox/value";

import { BlueprintSchema, lintBlueprint, type Blueprint } from "../src/build/blueprint";
import { carryWidgets, fitWidget, keptThresholds, withoutWidgets } from "../src/build/carry-widgets";
import type { WidgetConfig } from "../src/registry/types/widget";
import { toBlueprint } from "../src/templates/spec";
import { seededSpecs } from "./seeded";
import { lifts, WIDGET_EXPENSES, workouts } from "./widget-fixtures";

/** The published Expenses has no Customise, as only setup builds it: the widget one stands in, with its budget. */
const FEATURED = ["todo-list", "exercise"];

/** A template's widget titles, in its order. */
const widgetTitles = (components: readonly { type: string; title: string }[]) =>
  components.filter((c) => c.type === "widget").map((c) => c.title);

async function featured() {
  const specs = await seededSpecs();
  return [{ slug: "widget-expenses", spec: WIDGET_EXPENSES }, ...FEATURED.map((slug) => specs.find((s) => s.slug === slug)!)];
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

test("an answer without Gym's reps keeps every widget, the heaviest set without its reps; without weight it goes", async () => {
  const { spec } = (await featured())[2];
  const answer = baseOf(spec);
  const without = (key: string): Blueprint => ({
    ...answer,
    collections: answer.collections.map((c) => (c.key === "lifts" ? { ...c, fields: c.fields.filter((f) => f.key !== key) } : c)),
  });
  const widgets = (bp: Blueprint) => carryWidgets(bp, spec.components).components.filter((c) => (c.type as string) === "widget");
  const noReps = widgets(without("reps"));
  assert.deepEqual(noReps.map((c) => c.title), widgetTitles(spec.components));
  const heaviest = noReps.find((c) => c.title === "Heaviest set")!.config as WidgetConfig;
  assert.equal(heaviest.detailField, undefined);
  assert.equal(heaviest.field, "weight");
  // The weight is what the line measures: the card goes, the rest stay.
  assert.deepEqual(
    widgets(without("weight")).map((c) => c.title),
    widgetTitles(spec.components).filter((t) => t !== "Heaviest set"),
  );
});

test("a widget on a dropped table, or whose field changed type, is left out", async () => {
  const [finance, , gym] = await featured();
  // Expenses without Money in: every card reads Spending, so all of them stay.
  const noIncome: Blueprint = { ...baseOf(finance.spec), collections: baseOf(finance.spec).collections.filter((c) => c.key !== "income") };
  assert.deepEqual(widgetTitles(carryWidgets(noIncome, finance.spec.components).components), widgetTitles(finance.spec.components));
  // Gym's sets turned into text: the cards that sum them cannot.
  const answer = baseOf(gym.spec);
  const textSets: Blueprint = {
    ...answer,
    collections: answer.collections.map((c) =>
      c.key === "lifts" ? { ...c, fields: c.fields.map((f) => (f.key === "sets" ? { ...f, type: "text" as const, options: {} } : f)) } : c,
    ),
  };
  assert.deepEqual(widgetTitles(carryWidgets(textSets, gym.spec.components).components), ["This week", "Heaviest set", "Cost per visit"]);
  assert.equal(fitWidget(gym.spec.components.find((c) => c.title === "This month")!, textSets), null);
});

test("a related table that is gone, or keeps no date to join by, is dropped from the widget, which stays (Customise)", () => {
  const recent = {
    type: "widget",
    version: 1,
    title: "Recent workouts",
    config: { collection: "workouts", kind: "entries", titleField: "name", related: { collection: "lifts", label: "exercises" } },
  };
  const table = (c: typeof workouts) => ({ key: c.key, label: c.label, description: c.label, fields: c.fields });
  const bp = (others: (typeof workouts)[]): Pick<Blueprint, "collections"> => ({ collections: [table(workouts), ...others.map(table)] });
  assert.ok((fitWidget(recent, bp([lifts]))!.config as WidgetConfig).related, "with its date, the join stays");
  assert.equal((fitWidget(recent, bp([]))!.config as WidgetConfig).related, undefined);
  const noDate = { ...lifts, fields: lifts.fields.filter((f) => f.key !== "date") };
  const fitted = fitWidget(recent, bp([noDate]));
  assert.ok(fitted, "Recent workouts is kept");
  assert.equal((fitted.config as WidgetConfig).related, undefined);
});

const cfgOf = (bp: Blueprint, title: string) => bp.components.find((c) => c.title === title)!.config as WidgetConfig;

test("keptThresholds lists every kept card, with the limit, goal or cost it holds now and its period", async () => {
  const [finance, , gym] = await featured();
  assert.deepEqual(keptThresholds(finance.spec.components), [
    { title: "Spent this month", limit: 2500, period: "month" },
    { title: "Where it goes" },
    { title: "Adds up" },
    { title: "Last 7 days" },
  ]);
  const kept = keptThresholds(gym.spec.components);
  assert.deepEqual(kept[0], { title: "This week", goal: 4, period: "week" });
  assert.deepEqual(kept[1], { title: "Heaviest set" });
  assert.deepEqual(kept.find((k) => k.title === "Cost per visit"), { title: "Cost per visit", cost: 200, period: "month" });
});

test("the reply's numbers reach the kept widgets: the budget, the weekly goal and the membership cost", async () => {
  const [finance, , gym] = await featured();
  const f = carryWidgets(baseOf(finance.spec), finance.spec.components, [{ title: "Spent this month", limit: 4000 }]);
  assert.equal(cfgOf(f, "Spent this month").limit, 4000);
  const g = carryWidgets(baseOf(gym.spec), gym.spec.components, [
    { title: "This week", goal: 3 },
    { title: "Cost per visit", cost: 150 },
  ]);
  assert.equal(cfgOf(g, "This week").goal, 3);
  assert.equal(cfgOf(g, "Cost per visit").cost, 150);
  // None given, an unknown title, or a number for a threshold the card has not got: the template's own.
  const none = carryWidgets(baseOf(finance.spec), finance.spec.components);
  assert.equal(cfgOf(none, "Spent this month").limit, 2500);
  const odd = carryWidgets(baseOf(finance.spec), finance.spec.components, [
    { title: "Nope", limit: 9 },
    { title: "Where it goes", limit: 9 },
    { title: "Spent this month", goal: 9 },
    { title: "Spent this month", cost: 9 },
  ]);
  assert.deepEqual([cfgOf(odd, "Spent this month").limit, cfgOf(odd, "Where it goes").limit], [2500, undefined]);
  assert.equal(cfgOf(odd, "Spent this month").goal, undefined);
  assert.equal(cfgOf(odd, "Spent this month").cost, undefined);
});

test("a builder card the model added that measures a kept budget again is dropped; one measuring something else stays", async () => {
  const [finance, , gym] = await featured();
  const card = (type: string, title: string, config: Record<string, unknown>) => ({ type, version: 1, title, config });
  const titlesOf = (bp: Blueprint, type: string) => bp.components.filter((c) => c.type === type).map((c) => c.title);

  const answer = baseOf(finance.spec);
  const extras = [
    // The same monthly amount: duplicates of "Spent this month"'s budget.
    card("burndown", "Monthly budget", { collection: "expenses", field: "amount", budget: 4000, period: "month" }),
    card("goal", "Month's ceiling", {
      collection: "expenses",
      aggregate: "sum",
      field: "amount",
      period: "month",
      target: 4000,
      direction: "down",
    }),
    // Something else: one category, another period, a fixed span.
    card("goal", "Food under RM600", {
      collection: "expenses",
      aggregate: "sum",
      field: "amount",
      period: "month",
      target: 600,
      direction: "down",
      only: { field: "category", values: ["food"] },
    }),
    card("goal", "Today's ceiling", {
      collection: "expenses",
      aggregate: "sum",
      field: "amount",
      period: "today",
      target: 130,
      direction: "down",
    }),
    card("burndown", "Trip budget", {
      collection: "expenses",
      field: "amount",
      budget: 2000,
      from: "2026-11-01",
      to: "2026-11-10",
    }),
  ];
  const out = carryWidgets(
    { ...answer, components: [...answer.components, ...extras] } as Blueprint,
    finance.spec.components,
  );
  assert.deepEqual(titlesOf(out, "burndown"), ["Trip budget"]);
  assert.deepEqual(titlesOf(out, "goal"), ["Food under RM600", "Today's ceiling"]);
  // Without kept widgets nothing is dropped.
  const plain = { ...answer, components: [...answer.components, ...extras] } as Blueprint;
  assert.equal(carryWidgets(plain, []).components.length, plain.components.length);

  // Gym: "This week" counts days trained, which no goal counts (a goal counts entries: four exercises on one day are
  // four), so a weekly count or sum of exercises stays beside it.
  const ex = baseOf(gym.spec);
  const exExtras = [
    card("goal", "Exercises a week", { collection: "lifts", aggregate: "count", period: "week", target: 20 }),
    card("goal", "Sets a week", { collection: "lifts", aggregate: "sum", field: "sets", period: "week", target: 60 }),
  ];
  const exOut = carryWidgets({ ...ex, components: [...ex.components, ...exExtras] } as Blueprint, gym.spec.components);
  assert.deepEqual(titlesOf(exOut, "goal"), ["Exercises a week", "Sets a week"]);
});
