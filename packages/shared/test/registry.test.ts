import assert from "node:assert/strict";
import { test } from "node:test";

import { Type } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";

import { latestVersion, migrateConfig, MODULES, REGISTRY, registryEntry, type ComponentType } from "../src/registry/components";
import { defineComponent } from "../src/registry/module";
import { lintCollections, lintComponent, lintPage, type ConfigValidator, type RuleCollection } from "../src/registry/rules";

test("every type publishes its latest version with the module's schema", () => {
  for (const m of MODULES) {
    const latest = latestVersion(m.type);
    assert.ok(latest >= 1, `${m.type} has no version`);
    const entry = registryEntry(m.type, latest);
    assert.ok(entry, `${m.type} v${latest} is not in REGISTRY`);
    assert.equal(entry.schema, m.schema, `${m.type} v${latest} schema differs from the module's`);
  }
});

test("versions run 1..latest with a migrateUp on every step after the first", () => {
  for (const m of MODULES) {
    const versions = REGISTRY.filter((r) => r.type === m.type).map((r) => r.version);
    assert.deepEqual(versions, Array.from({ length: m.version }, (_, i) => i + 1), m.type);
    for (const v of m.versions.filter((e) => e.version > 1)) assert.equal(typeof v.migrateUp, "function", `${m.type} v${v.version}`);
  }
});

test("an unknown type has no latest version", () => {
  assert.equal(latestVersion("nope" as ComponentType), 0);
});

// Configs as the builder writes them; each is valid against its type's latest schema.
const FIXTURES: { type: ComponentType; config: Record<string, unknown> }[] = [
  { type: "form", config: { collection: "expenses" } },
  { type: "table", config: { collection: "expenses", columns: ["amount", "note"] } },
  { type: "summary_card", config: { collection: "expenses", label: "Spent", aggregate: "sum", field: "amount", period: "month" } },
  { type: "goal", config: { collection: "steps", aggregate: "sum", field: "count", period: "week", target: 70000 } },
  { type: "streak", config: { collection: "workouts" } },
  { type: "filter_chips", config: { collection: "expenses", field: "category" } },
  {
    type: "widget",
    config: { collection: "expenses", kind: "total", aggregate: "sum", field: "amount", period: "month", limit: 3000, home: { order: 1, caption: ["of_limit", "days_left"] }, page: { title: "{month}" } },
  },
];

test("fixtures validate against the latest schema", () => {
  for (const { type, config } of FIXTURES) {
    const entry = registryEntry(type, latestVersion(type));
    assert.ok(entry, type);
    assert.ok(Value.Check(entry.schema, config), `${type}: ${[...Value.Errors(entry.schema, config)].map((e) => `${e.path} ${e.message}`).join("; ")}`);
  }
});

test("migrateConfig leaves a latest-version config as it is", () => {
  for (const { type, config } of FIXTURES) {
    const latest = latestVersion(type);
    const out = migrateConfig(type, latest, config);
    assert.equal(out.version, latest, type);
    assert.equal(out.config, config, type);
  }
});

test("migrateConfig throws when a step has no migration", () => {
  assert.throws(() => migrateConfig("form", 0, { collection: "expenses" }), /No migration for form v0 -> v1/);
});

test("defineComponent refuses a version 2 without migrateUp", () => {
  const def = { type: "probe", schema: Type.Object({}), label: "Probe", lint: () => [], fieldKeys: () => [] };
  assert.throws(() => defineComponent({ ...def, version: 2 }), /probe v2 needs migrateUp/);
  const m = defineComponent({
    ...def,
    version: 2,
    history: [{ version: 1, schema: Type.Object({ old: Type.String() }) }],
    migrateUp: ({ old, ...rest }) => ({ ...rest, renamed: old }),
  });
  assert.deepEqual(
    m.versions.map((v) => v.version),
    [1, 2],
  );
  assert.deepEqual(m.versions[1]!.migrateUp!({ old: "x" }), { renamed: "x" });
});

// The rules, with the schema check injected the way the web app injects Ajv.
const typeboxCheck: ConfigValidator = (type, version, config) => {
  const entry = registryEntry(type, version);
  if (!entry) return { ok: false, errors: [`Unknown component ${type} v${version}`] };
  return Value.Check(entry.schema, config) ? { ok: true } : { ok: false, errors: [...Value.Errors(entry.schema, config)].map((e) => `${e.path} ${e.message}`) };
};
const expenses: RuleCollection = {
  key: "expenses",
  fields: [
    { key: "amount", type: "number", options: {} },
    { key: "note", type: "text", options: {} },
    { key: "category", type: "select", options: { choices: [{ value: "a" }, { value: "b" }, { value: "c" }] } },
    { key: "date", type: "date", options: {} },
  ],
};
const cols = new Map([[expenses.key, expenses]]);

test("lintCollections passes a dated collection and flags an undated one", () => {
  assert.deepEqual(lintCollections([expenses]), []);
  const undated = { key: "x", fields: [{ key: "n", type: "number", options: {} }] };
  assert.match(lintCollections([undated]).join("\n"), /collection x: needs one date or datetime field/);
});

test("lintComponent uses the injected schema check after the version check", () => {
  const form = { type: "form", version: latestVersion("form"), config: { collection: "expenses" } };
  assert.deepEqual(lintComponent(form, cols, "c0", typeboxCheck), []);
  assert.deepEqual(lintComponent({ ...form, version: 99 }, cols, "c0", typeboxCheck), [`c0: version must be ${latestVersion("form")}`]);
  assert.deepEqual(lintComponent(form, cols, "c0", () => ({ ok: false, errors: ["/collection bad"] })), ["c0.config/collection bad"]);
  assert.deepEqual(lintComponent({ ...form, config: { collection: "nope" } }, cols, "c0", typeboxCheck), ["c0: unknown collection nope"]);
  assert.deepEqual(lintComponent({ type: "nope", version: 1, config: {} }, cols, "c0", typeboxCheck), ["c0: unknown component type nope"]);
});

test("lintPage asks for a form on every collection", () => {
  const where = (i: number) => `c${i}`;
  assert.match(lintPage([], cols, where).join("\n"), /collection expenses has no form component/);
  const page = FIXTURES.filter((f) => f.type === "form" || f.type === "table").map(({ type, config }) => ({ type, version: latestVersion(type), config }));
  assert.deepEqual(lintPage(page, cols, where), []);
});

test("goal, streak and summary_card: only narrows to one kind of entry, and a label naming one kind needs it", () => {
  const drinks: RuleCollection = {
    key: "drinks",
    fields: [
      { key: "when", type: "datetime", options: {} },
      { key: "amount", type: "number", options: {} },
      { key: "type", type: "select", options: { choices: [{ value: "water", label: "Water" }, { value: "coffee", label: "Coffee" }] } },
      { key: "cold", type: "boolean", options: {} },
    ],
  };
  const lint = (type: ComponentType, config: Record<string, unknown>) =>
    lintComponent({ type, version: latestVersion(type), config: { collection: "drinks", ...config } }, new Map([["drinks", drinks]]), "c0", typeboxCheck);
  const goal = { aggregate: "sum", field: "amount", period: "today", target: 2000 };
  const water = { field: "type", values: ["water"] };

  assert.deepEqual(lint("goal", { ...goal, label: "Water", only: water }), []);
  assert.deepEqual(lint("streak", { field: "amount", min: 2000, label: "Days at 2 L", only: water }), []);
  assert.deepEqual(lint("summary_card", { label: "Cold drinks", aggregate: "count", period: "week", only: { field: "cold", values: ["true"] } }), []);
  assert.deepEqual(lint("goal", { ...goal, label: "Drinks" }), [], "a label naming no choice counts every entry");
  assert.deepEqual(lint("summary_card", { label: "Water and coffee today", aggregate: "sum", field: "amount", period: "today" }), [], "every choice named is every entry");

  assert.deepEqual(lint("goal", { ...goal, label: "Water" }), [
    'c0: label "Water" names water of type, but the figure counts every entry; set only {"field":"type","values":["water"]} to count just those, or rename the label',
  ]);
  assert.match(lint("summary_card", { label: "Coffee this week", aggregate: "count", period: "week" }).join("\n"), /set only \{"field":"type","values":\["coffee"\]\}/);
  assert.deepEqual(lint("goal", { ...goal, only: { field: "amount", values: ["1"] } }), ["c0: only.field must be a select or boolean field (amount is number)"]);
  assert.deepEqual(lint("goal", { ...goal, only: { field: "type", values: ["tea"] } }), ["c0: only.values: tea is not a value of type (water, coffee)"]);
  assert.deepEqual(lint("streak", { only: { field: "type", values: ["water", "coffee"] } }), ["c0: only lists every value of type; leave only out to count every entry"]);
});
