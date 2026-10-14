import assert from "node:assert/strict";
import { test } from "node:test";

import { BlueprintSchema, lintBlueprint, type Blueprint } from "../src/build/blueprint";
import { needLines, NeedSchema } from "../src/build/need";
import { asTemplateField, structureLines, structureOfSpec, StructureSchema } from "../src/build/structure";
import { validateAgainst } from "../src/registry/validate";
import { checkTemplateSpec, toBlueprint } from "../src/templates/spec";
import { fieldHint, overviewCards, storesLine } from "../src/templates/describe";
import { builtIn, galleryChips, splitStarters, starterFirst } from "../src/templates/gallery";
import { seededSpecs } from "./seeded";

const blueprint = (): Blueprint => ({
  app: { name: "Gym", slug: "gym", description: "Workouts" },
  collections: [
    {
      key: "workouts",
      label: "Workouts",
      description: "Each set lifted.",
      fields: [
        { key: "done_at", label: "Done at", type: "datetime", description: "", options: { defaultNow: true } },
        { key: "reps", label: "Reps", type: "number", description: "", options: {} },
      ],
    },
  ],
  components: [
    { type: "form", version: 1, title: "Log a set", config: { collection: "workouts", fields: ["done_at", "reps"] } },
  ],
});

test("every seeded template passes the spec checks with no errors and no warnings (TypeBox seam)", async () => {
  for (const { slug, spec } of await seededSpecs()) {
    const check = checkTemplateSpec(spec);
    assert.ok(check.ok, `${slug}: ${check.ok ? "" : check.errors.join("; ")}`);
    assert.deepEqual(check.warnings, [], `${slug} warnings`);
    assert.ok(
      validateAgainst(
        BlueprintSchema,
        toBlueprint({ ...spec, components: spec.components.filter((c) => c.type !== "custom") }),
      ).ok,
      `${slug} as a blueprint`,
    );
  }
});

test("the blueprint schema refuses a bad slug and an unknown component type", () => {
  const bad = { ...blueprint(), app: { ...blueprint().app, slug: "Not A Slug" } };
  assert.equal(validateAgainst(BlueprintSchema, bad).ok, false);
  const unknown = { ...blueprint(), components: [{ type: "pie_of_doom", version: 1, title: "x", config: {} }] };
  assert.equal(validateAgainst(BlueprintSchema, unknown).ok, false);
});

test("lintBlueprint reports collection and component problems, and takes a config validator", () => {
  const bp = blueprint();
  const dup = { ...bp, collections: [bp.collections[0], bp.collections[0]] };
  assert.ok(lintBlueprint(dup).some((e) => e.includes("collection keys must be unique")));
  const wrongVersion = { ...bp, components: [{ ...bp.components[0], version: 99 }] };
  assert.ok(lintBlueprint(wrongVersion).some((e) => e.startsWith("components[0] (form): version must be")));
  const refused = lintBlueprint(bp, () => ({ ok: false, errors: ["/fields nope"] }));
  assert.deepEqual(refused, ["components[0] (form).config/fields nope"]);
});

test("need and structure: schema, lines and a template's tables", async () => {
  assert.ok(validateAgainst(NeedSchema, { pain: "too many", decision: "rest today?", rules: ["3 sets"] }).ok);
  assert.equal(
    needLines({ pain: "pain", decision: "what", rules: ["r1"] }),
    "Pain point: pain\nAt a glance they decide: what\nRule: r1",
  );
  const [first] = await seededSpecs();
  const structure = structureOfSpec(first.spec);
  assert.ok(StructureSchema.safeParse(structure).success);
  assert.equal(structure.tables.length, first.spec.collections.length);
  assert.match(structureLines(structure), /^- /);
  const select = { name: "Muscle", type: "select" as const, choices: ["Chest", "Back", "Legs", "Arms"] };
  assert.equal(fieldHint(asTemplateField(select)), "choice: chest, back, legs…");
  assert.equal(StructureSchema.safeParse({ tables: [] }).success, false);
});

test("describe and gallery helpers", async () => {
  const [first] = await seededSpecs();
  assert.equal(storesLine(first.spec), first.spec.collections.map((c) => c.label.toLowerCase()).join(", "));
  const seen = overviewCards(first.spec);
  assert.equal(seen.forms, first.spec.components.filter((c) => c.type === "form").length);
  const list = [
    { slug: "c", starter: false, isDefault: false, category: "money" as const },
    { slug: "b", starter: false, isDefault: true, category: "health" as const },
    { slug: "a", starter: true, isDefault: true, category: "other" as const },
  ];
  assert.deepEqual(
    starterFirst(list).map((t) => t.slug),
    ["a", "b", "c"],
  );
  assert.deepEqual(
    builtIn(list).map((t) => t.slug),
    ["a", "b"],
  );
  assert.deepEqual(
    splitStarters(list).starters.map((t) => t.slug),
    ["a"],
  );
  const labels = {
    health: "Health",
    money: "Money",
    business: "Business",
    travel: "Travel",
    habits: "Habits",
    other: "Other",
  };
  assert.deepEqual(
    galleryChips(list, [1], { starters: true, labels }).map((c) => c.value),
    ["all", "starters", "health", "money", "other", "yours"],
  );
});
