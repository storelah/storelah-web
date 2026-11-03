/**
 * Template spec v2 (docs/architecture/template-foundation.md section 1) on the web's Ajv validator: every spec with no
 * specVersion checks and builds exactly as it did before v2 (the snapshot was taken from the code before it), Gym and
 * To-do are v2 for Home's entries only, and the Expenses v2 fixture passes the seed's checks.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ALL_TEMPLATES as DEFAULT_TEMPLATES } from "./fixtures/templates";
import { checkTemplateSpec, needsSetup, seedProblems, toBlueprint } from "@/lib/templates/spec";
import { EXPENSES_V2 } from "../../packages/shared/test/expenses-v2";

const snapshot = JSON.parse(readFileSync(new URL("./fixtures/old-specs.snapshot.json", import.meta.url), "utf8")) as Record<string, { ok: boolean; warnings: string[]; blueprint: unknown }>;

test("old specs: each template Storelah has seeded but Expenses checks and builds as the snapshot from before v2 says", () => {
  const old = DEFAULT_TEMPLATES.filter((d) => !needsSetup(d.spec));
  assert.deepEqual(DEFAULT_TEMPLATES.filter((d) => needsSetup(d.spec)).map((d) => d.slug), ["personal-finance"]);
  assert.deepEqual(Object.keys(snapshot).sort(), old.map((d) => d.slug).sort());
  for (const d of old) {
    const check = checkTemplateSpec(d.spec);
    assert.deepEqual({ ok: check.ok, warnings: check.warnings, blueprint: toBlueprint(d.spec) }, snapshot[d.slug], d.slug);
  }
});

test("Gym and To-do are v2 for Home's entries only: no engine, no setup, no fixed layout", () => {
  for (const slug of ["exercise", "todo-list"]) {
    const { spec } = DEFAULT_TEMPLATES.find((d) => d.slug === slug)!;
    assert.equal(spec.specVersion, 2, slug);
    assert.ok(spec.layout?.home?.entries, slug);
    assert.equal(spec.engine, undefined);
    assert.equal(spec.setup, undefined);
    assert.notEqual(spec.layout?.fixed, true);
    assert.deepEqual(seedProblems(spec), [], slug);
  }
});

test("the published Expenses, its text day field included, passes the seed path on Ajv", () => {
  assert.deepEqual(seedProblems(DEFAULT_TEMPLATES.find((d) => d.slug === "personal-finance")!.spec), []);
  assert.deepEqual(seedProblems(EXPENSES_V2), []);
  const check = checkTemplateSpec(EXPENSES_V2);
  assert.ok(check.ok);
  assert.equal(check.spec.collections.find((c) => c.key === "commitments")?.fields.find((f) => f.key === "day")?.type, "text");
});

test("a locked table with no engine is refused on Ajv too", () => {
  const spec = structuredClone(EXPENSES_V2);
  delete spec.engine;
  const problems = seedProblems(spec);
  assert.ok(problems.some((p) => /a locked table needs an engine/.test(p)), problems.join("\n"));
});
