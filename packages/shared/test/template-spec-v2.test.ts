import assert from "node:assert/strict";
import { test } from "node:test";

import { lintPage } from "../src/registry/rules";
import type { BlocksConfig } from "../src/registry/types/blocks";
import { checkTemplateSpec, migrateSpecComponents, toBlueprint, type TemplateSpec } from "../src/templates/spec";
import { EXPENSES_V2 } from "./expenses-v2";

const copy = (spec: TemplateSpec): TemplateSpec => structuredClone(spec);
const errorsOf = (value: unknown) => {
  const check = checkTemplateSpec(value);
  return check.ok ? [] : check.errors;
};

test("the Expenses v2 fixture passes the seed path: no errors and no warnings, its text `day` included", () => {
  const check = checkTemplateSpec(EXPENSES_V2);
  assert.ok(check.ok, check.ok ? "" : check.errors.join("\n"));
  assert.deepEqual(check.warnings, []);
  const day = check.spec.collections.find((c) => c.key === "commitments")!.fields.find((f) => f.key === "day")!;
  assert.equal(day.type, "text");
});

test("one pay month moves the page: every pager shares `pm`, of one type, from the first pay month to six ahead", () => {
  const cards = EXPENSES_V2.components.filter((c) => c.type === "blocks").map((c) => c.config as BlocksConfig);
  const paged = cards.filter((c) => c.pages);
  assert.deepEqual(paged.map((c) => c.key), ["pay_month", "daily_spending", "calendar", "salary_breakdown"]);
  for (const c of paged) {
    const { onSwipe: _, ...pages } = c.pages!;
    assert.deepEqual(pages, { by: "payMonth", state: "pm", from: "first", to: 6 }, c.key);
    assert.deepEqual((c.state as Record<string, unknown>).pm, { type: "period", default: "current", shared: true }, c.key);
  }
  // A swipe or the header's arrows clear the calendar's day, which every card that moves the page shares.
  for (const c of paged.filter((p) => p.key !== "salary_breakdown")) assert.deepEqual(c.pages?.onSwipe, [{ do: "set", state: "calDay", to: null }], c.key);
  const twoTypes = copy(EXPENSES_V2);
  (twoTypes.components[3].config as { state: Record<string, unknown> }).state.pm = { type: "date", default: null, shared: true };
  assert.ok(errorsOf(twoTypes).some((e) => /shared state pm is a date here and a period on another card/.test(e)), errorsOf(twoTypes).join("\n"));
});

test("a locked table forms no page warning, an open one still needs its form", () => {
  const cols = new Map([
    ["plan", { key: "plan", write: "locked" as const, fields: [] }],
    ["expenses", { key: "expenses", fields: [] }],
  ]);
  const lines = lintPage([], cols, (i) => `components[${i}]`);
  assert.deepEqual(lines, ["collection expenses has no form component; add one so users can enter data"]);
});

test("a locked table with no engine is refused", () => {
  const spec = copy(EXPENSES_V2);
  delete spec.engine;
  assert.ok(errorsOf(spec).some((e) => /collection commitments: a locked table needs an engine/.test(e)), errorsOf(spec).join("\n"));
});

test("v2 keys need specVersion 2", () => {
  const spec = copy(EXPENSES_V2);
  delete spec.specVersion;
  assert.ok(errorsOf(spec).some((e) => /specVersion 2/.test(e)));
});

test("an engine needs setup, and its tables and refs must point at something", () => {
  const noSetup = copy(EXPENSES_V2);
  delete noSetup.setup;
  assert.ok(errorsOf(noSetup).some((e) => /engine needs setup/.test(e)));

  const badTable = copy(EXPENSES_V2);
  badTable.engine!.tables.plan = "nothing";
  assert.ok(errorsOf(badTable).some((e) => /engine\.tables\.plan: unknown collection nothing/.test(e)));

  const badRef = copy(EXPENSES_V2);
  badRef.engine!.repeats[0].amount = "$answers.wages";
  assert.ok(errorsOf(badRef).some((e) => /\$answers\.wages/.test(e)));

  const missingColumn = copy(EXPENSES_V2);
  missingColumn.collections[2].fields = missingColumn.collections[2].fields.filter((f) => f.key !== "day");
  assert.ok(errorsOf(missingColumn).some((e) => /engine\.tables\.commitments: needs a day field/.test(e)));
});

test("setup's steps, checks and writes are checked", () => {
  const dupe = copy(EXPENSES_V2);
  dupe.setup!.steps[1] = { ...dupe.setup!.steps[1], id: "salary" };
  assert.ok(errorsOf(dupe).some((e) => /step id salary is used twice/.test(e)));

  const badCheck = copy(EXPENSES_V2);
  badCheck.setup!.checks![0].step = "nowhere";
  assert.ok(errorsOf(badCheck).some((e) => /checks\[0\]: unknown step nowhere/.test(e)));

  const badWrite = copy(EXPENSES_V2);
  badWrite.setup!.writes![0] = { table: "commitments", rows: "$answers.salary" };
  assert.ok(errorsOf(badWrite).some((e) => /writes\[0\]: \$answers\.salary is not a list/.test(e)));

  const noEngine = copy(EXPENSES_V2);
  delete noEngine.engine;
  for (const c of noEngine.collections) c.write = "open";
  assert.ok(errorsOf(noEngine).some((e) => /\$engine\.firstStart needs an engine/.test(e)));
});

test("closed schemas: an unknown key or a style key is refused", () => {
  const extra = copy(EXPENSES_V2) as unknown as { setup: { steps: Record<string, unknown>[] } };
  extra.setup.steps[0].color = "#ff0000";
  assert.equal(checkTemplateSpec(extra).ok, false);
});

test("a component's $answers is checked with the step's min", () => {
  const spec = copy(EXPENSES_V2);
  spec.components.push({ type: "widget", version: 1, title: "Cost per day", config: { collection: "expenses", kind: "cost_per_use", cost: "$answers.salary", currency: "MYR", period: "month", dayLabel: "days" } });
  const check = checkTemplateSpec(spec);
  assert.ok(check.ok, check.ok ? "" : check.errors.join("\n"));
  // The stored config keeps its ref; adoption fills it in.
  assert.equal((check.spec.components.at(-1)!.config as { cost?: unknown }).cost, "$answers.salary");

  const unknown = copy(spec);
  (unknown.components.at(-1)!.config as { cost?: unknown }).cost = "$answers.wages";
  assert.ok(errorsOf(unknown).some((e) => /\$answers\.wages/.test(e)));
});

test("toBlueprint throws on a spec with setup or an engine, and drops spec-only keys otherwise", () => {
  assert.throws(() => toBlueprint(EXPENSES_V2), /set up/);
  const open = copy(EXPENSES_V2);
  delete open.setup;
  delete open.engine;
  for (const c of open.collections) c.write = "open";
  const bp = toBlueprint(open);
  for (const c of bp.collections) {
    assert.deepEqual(Object.keys(c).sort(), ["description", "fields", "key", "label"]);
  }
});

test("components are migrated before their version is checked", () => {
  const spec = copy(EXPENSES_V2);
  spec.components[0] = { ...spec.components[0], version: 1, config: { collection: "expenses", label: "old" } };
  const migrated = migrateSpecComponents(spec, () => 2, (_type, from, config) => ({ version: from + 1, config: { ...config, migrated: true } }));
  assert.deepEqual(migrated.components[0], { ...spec.components[0], version: 2, config: { collection: "expenses", label: "old", migrated: true } });
  // A component with no migration path is left as it was, for the version check to name.
  const stuck = migrateSpecComponents(spec, () => 2, () => {
    throw new Error("No migration");
  });
  assert.equal(stuck.components[0].version, 1);
});
