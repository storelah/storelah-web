import assert from "node:assert/strict";
import { test } from "node:test";

import { BlueprintSchema, lintBlueprint, type Blueprint } from "../src/build/blueprint";
import { needLines, NeedSchema } from "../src/build/need";
import { asTemplateField, structureLines, structureOfSpec, StructureSchema } from "../src/build/structure";
import { pickDateFieldKey } from "../src/registry/fields";
import { validateAgainst } from "../src/registry/validate";
import { blueprintOf, checkTemplateSpec, needsSetup } from "../src/templates/spec";
import { fieldHint, overviewCards, storesLine, templateCopy } from "../src/templates/describe";
import { featured, FEATURED_TEMPLATE_SLUGS } from "../src/templates/gallery";
import { EXPENSES_V2 } from "./expenses-v2";
import { defaultSpecs, seededSpecs, type Seeded } from "./seeded";

const blueprint = (): Blueprint => ({
  app: { name: "Gym", slug: "gym", description: "Workouts" },
  collections: [
    {
      key: "workouts",
      label: "Workouts",
      description: "Each set lifted.",
      fields: [
        {
          key: "done_at",
          label: "Done at",
          type: "datetime",
          description: "When the set was done",
          options: { defaultNow: true },
        },
        { key: "reps", label: "Reps", type: "number", description: "How many reps, digits only", options: {} },
      ],
    },
  ],
  components: [
    { type: "form", version: 1, title: "Log a set", config: { collection: "workouts", fields: ["done_at", "reps"] } },
  ],
});

// The template-only types (custom, widget: never the builder's) are not in the blueprint schema the model answers in.
test("every seeded template passes the spec checks with no errors and no warnings (TypeBox seam)", async () => {
  for (const { slug, spec } of await seededSpecs()) {
    const check = checkTemplateSpec(spec);
    assert.ok(check.ok, `${slug}: ${check.ok ? "" : check.errors.join("; ")}`);
    assert.deepEqual(check.warnings, [], `${slug} warnings`);
    assert.ok(
      validateAgainst(
        BlueprintSchema,
        blueprintOf({ ...spec, components: spec.components.filter((c) => !["custom", "widget", "blocks"].includes(c.type)) }),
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

test("every field needs a context: the schema refuses an empty one and the lint one of only spaces", () => {
  const withContext = (description: string): Blueprint => {
    const bp = blueprint();
    const [col] = bp.collections;
    return { ...bp, collections: [{ ...col, fields: [col.fields[0], { ...col.fields[1], description }] }] };
  };
  assert.equal(validateAgainst(BlueprintSchema, withContext("")).ok, false);
  const spaces = withContext("   ");
  assert.equal(validateAgainst(BlueprintSchema, spaces).ok, true);
  assert.ok(
    lintBlueprint(spaces).includes(
      "collection workouts, field reps: write a one-line description of what its value is",
    ),
  );
  assert.deepEqual(lintBlueprint(withContext("How many reps, digits only")), []);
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
    { slug: "todo-list", isDefault: false },
    { slug: "habit-tracker", isDefault: true },
    { slug: "todo-list", isDefault: true },
    { slug: "gym-dashboard", isDefault: true },
    { slug: "exercise", isDefault: true },
    { slug: "personal-finance", isDefault: true },
  ];
  assert.deepEqual(
    featured(list).map((t) => t.slug),
    ["personal-finance"],
  );
});

test("a template's page tells its story, else its good-for line, else its description, each fact once", () => {
  const told = {
    description: "Days at the gym",
    goodFor: "Anyone who trains",
    story: "Joe trains four days a week.",
    examples: ["Squat 3x8 at 80"],
  };
  // A story tells what the description sums up: the description is not said again under the byline.
  assert.deepEqual(templateCopy(told), {
    lead: null,
    story: "Joe trains four days a week.",
    examples: ["Squat 3x8 at 80"],
  });
  // Anyone's published template has neither: its good-for line is the paragraph, its description the line above.
  assert.deepEqual(templateCopy({ ...told, story: "", examples: [] }), {
    lead: "Days at the gym",
    story: "Anyone who trains",
    examples: [],
  });
  // With no good-for line either, the description is the paragraph, said once.
  assert.deepEqual(templateCopy({ ...told, story: "", goodFor: "", examples: [] }), {
    lead: null,
    story: "Days at the gym",
    examples: [],
  });
  assert.deepEqual(templateCopy({ description: "", goodFor: "", story: "", examples: [] }), {
    lead: null,
    story: "",
    examples: [],
  });
});

test("each featured template tells a story and gives things to say", async () => {
  const seeded = (await defaultSpecs()) as (Seeded & { name: string; story?: string; examples?: string[] })[];
  for (const slug of FEATURED_TEMPLATE_SLUGS) {
    const d = seeded.find((s) => s.slug === slug);
    assert.ok(d, slug);
    assert.ok(d.story && d.story.length <= 400, `${slug}: a short story`);
    assert.ok(d.examples && d.examples.length >= 3, `${slug}: things to say`);
    for (const e of d.examples)
      assert.ok(e.trim() === e && e.length > 0 && !/["“”]/.test(e), `${slug}: "${e}" as said`);
  }
  assert.deepEqual(
    FEATURED_TEMPLATE_SLUGS.map((slug) => seeded.find((s) => s.slug === slug)?.name),
    ["Expenses", "To-do"],
  );
});

// To-do and Gym are built from widgets; a number the person states once (a membership's cost, a weekly goal) lives on the
// one card that measures against it.
test("Gym's membership cost and weekly goal each live on one card", async () => {
  const seeded = await seededSpecs();
  const holding = (slug: string, key: "limit" | "cost" | "goal") =>
    seeded
      .find((s) => s.slug === slug)!
      .spec.components.filter((c) => c.type === "widget" && (c.config as Record<string, unknown>)[key] !== undefined)
      .map((c) => [c.title, (c.config as Record<string, number>)[key]]);
  assert.deepEqual(holding("exercise", "cost"), [["Cost per visit", 200]]);
  assert.deepEqual(holding("exercise", "goal"), [["This week", 4]]);
});

test("Expenses is published with the prototype's eight categories, set up by its steps, and no widgets", async () => {
  const seeded = await seededSpecs();
  const { spec } = seeded.find((s) => s.slug === "personal-finance")!;
  assert.deepEqual(spec, { ...EXPENSES_V2, preview: spec.preview });
  assert.ok(needsSetup(spec));
  assert.equal(spec.preview?.today, "2026-11-15");
  const category = spec.collections.find((c) => c.key === "expenses")!.fields.find((f) => f.key === "category")!;
  // poc.html's CATS, and the description names each, so speech can file to any of them.
  assert.deepEqual(category.options?.choices?.map((c) => c.label), ["Food", "Transport", "Shopping", "Fun", "Groceries", "Personal care", "Health", "Other"]);
  for (const { label } of category.options!.choices!) assert.ok(category.description.includes(label), label);
  assert.deepEqual([...new Set(spec.components.map((c) => c.type))].sort(), ["blocks", "form"]);
  assert.deepEqual(spec.components.filter((c) => c.type === "blocks").map((c) => c.title), ["Pay month", "Spending breakdown", "Calendar", "Salary breakdown", "Daily spending"]);
});

test("To-do's due date is its table's date field, and To-do and Gym use only widgets on their page", async () => {
  const seeded = await seededSpecs();
  const todo = seeded.find((s) => s.slug === "todo-list")!;
  const tasks = todo.spec.collections.find((c) => c.key === "tasks")!;
  assert.equal(pickDateFieldKey(tasks.fields), "due");
  for (const slug of ["todo-list", "exercise"]) {
    const spec = seeded.find((s) => s.slug === slug)!.spec;
    assert.deepEqual([...new Set(spec.components.map((c) => c.type))].sort(), ["form", "table", "widget"], slug);
    const home = spec.components.filter((c) => c.type === "widget" && (c.config as { home?: unknown }).home);
    assert.deepEqual(home.map((c) => (c.config as { home: { order: number } }).home.order).sort(), [1, 2], `${slug}: two Home widgets`);
  }
});
