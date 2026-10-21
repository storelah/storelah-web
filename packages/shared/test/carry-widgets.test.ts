import assert from "node:assert/strict";
import { test } from "node:test";

import { Value } from "@sinclair/typebox/value";

import { BlueprintSchema, lintBlueprint, type Blueprint } from "../src/build/blueprint";
import { carryWidgets, fitWidget, widgetTitles, withoutWidgets } from "../src/build/carry-widgets";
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
