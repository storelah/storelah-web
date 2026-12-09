import assert from "node:assert/strict";
import { test } from "node:test";

import { lintPage } from "../src/registry/rules";
import type { BlocksConfig } from "../src/registry/types/blocks";
import { minCatalogueOf } from "../src/blocks/check";
import { appConfigOf, checkTemplateSpec, migrateSpecComponents, needsSetup, tableRulesOf, toBlueprint, type TemplateSpec } from "../src/templates/spec";
import { LIM_EXAMPLES, TO_DO_SPEC } from "../src/templates/todo";
import { AINA_SPENDING } from "../src/templates/expenses-sample";
import { limSample } from "../src/templates/todo-sample";
import { EXPENSES_V2 } from "./expenses-v2";
import { defaultSpecs } from "./seeded";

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
  assert.deepEqual(paged.map((c) => c.key), ["pay_month", "spending_breakdown", "calendar", "salary_breakdown", "daily_spending"]);
  for (const c of paged) {
    const { onSwipe: _, ...pages } = c.pages!;
    assert.deepEqual(pages, { by: "payMonth", state: "pm", from: "first", to: 6 }, c.key);
    assert.deepEqual((c.state as Record<string, unknown>).pm, { type: "period", default: "current", shared: true }, c.key);
  }
  // A swipe or the header's arrows clear the calendar's day, which every card that moves the page shares.
  for (const c of paged.filter((p) => !p.key.endsWith("_breakdown"))) assert.deepEqual(c.pages?.onSwipe, [{ do: "set", state: "calDay", to: null }], c.key);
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

// ---- To-do ------------------------------------------------------------------------------------------------------------

test("the published To-do passes the seed path with its preview: no errors, no warnings, catalogue 5", async () => {
  const todo = (await defaultSpecs()).find((d) => d.slug === "todo");
  assert.ok(todo);
  const check = checkTemplateSpec(todo.spec);
  assert.ok(check.ok, check.ok ? "" : check.errors.join("\n"));
  assert.deepEqual(check.warnings, []);
  assert.equal(minCatalogueOf(todo.spec), 5);
  // No setup: "Use this template" makes it as it is, with its layout fixed and both lists open.
  assert.equal(needsSetup(TO_DO_SPEC), false);
  assert.deepEqual(tableRulesOf(TO_DO_SPEC), {
    work: { writePolicy: "open", schemaLocked: true, signedFieldKey: null },
    personal: { writePolicy: "open", schemaLocked: true, signedFieldKey: null },
  });
  assert.deepEqual(Object.keys(appConfigOf(TO_DO_SPEC) ?? {}).sort(), ["data", "layout", "minCatalogue", "notify"]);
});

test("a template's lists are open tables of its own, each once, and Recently added reads them", () => {
  const errorsWith = (layout: Partial<NonNullable<TemplateSpec["layout"]>>) => errorsOf({ ...copy(TO_DO_SPEC), layout: { ...TO_DO_SPEC.layout, ...layout } });
  assert.ok(errorsWith({ lists: ["work", "chores"] }).includes("layout.lists: unknown collection chores"));
  assert.ok(errorsWith({ lists: ["work", "work"] }).includes("layout.lists: each table once"));
  const locked = copy(EXPENSES_V2);
  locked.layout = { ...locked.layout, lists: ["expenses", "plan"] };
  assert.ok(errorsOf(locked).includes("layout.lists: plan is locked, and a row moves only between open tables"), errorsOf(locked).join("\n"));
  // Recently added reads every list: each has its fields, a date to be due on and a yes or no to be done.
  const { lists: _, ...noLists } = TO_DO_SPEC.layout!;
  assert.ok(errorsOf({ ...copy(TO_DO_SPEC), layout: noLists }).includes("layout.home.recent: it reads the tables of layout.lists, and there are none"));
  const recent = (over: object) => errorsWith({ home: { ...TO_DO_SPEC.layout!.home, recent: { ...TO_DO_SPEC.layout!.home!.recent!, ...over } } });
  assert.ok(recent({ time: "when" }).includes("layout.home.recent: work has no field when"));
  assert.ok(recent({ due: "time" }).includes("layout.home.recent: personal's time is not a date field"));
  assert.ok(recent({ done: "what" }).includes("layout.home.recent: work's what is not a yes or no field"));
});

test("a When column joins a date field with a field for its time", () => {
  const spec = copy(TO_DO_SPEC);
  spec.collections[1].data!.columns[1] = { when: { date: "time", time: "hour" } };
  const lines = errorsOf(spec);
  assert.ok(lines.includes("collection personal: data column when.date time is not a date field"), lines.join("\n"));
  assert.ok(lines.includes("collection personal: data column when.time hour is not a field"), lines.join("\n"));
});

test("a row's preview reads fields of its own table: a title, an amount or a tick, and its lines", () => {
  // poc.html v70 viewSheet: every template previews a row before its form.
  assert.deepEqual(TO_DO_SPEC.collections.map((c) => [c.key, c.data?.view?.tick, c.data?.view?.rows.length, c.data?.view?.badges?.length]), [["work", "done", 1, 1], ["personal", "done", 1, 1]]);
  assert.deepEqual(EXPENSES_V2.collections.filter((c) => c.data?.view).map((c) => [c.key, c.data!.view!.amount]), [["expenses", "amount"], ["income", "amount"]]);
  const spec = copy(TO_DO_SPEC);
  spec.collections[1].data!.view = { title: "how", tick: "what", rows: [{ when: { date: "time" }, label: "When" }, { logged: "done", label: "When" }], badges: [{ field: "size" }], more: [{ field: "type" }] };
  const lines = errorsOf(spec);
  for (const line of [
    "collection personal: data view title how is not a field",
    "collection personal: data view tick what is not a boolean field",
    "collection personal: data view row when.date time is not a date field",
    "collection personal: data view row done is not a date field",
    "collection personal: data view row size is not a field",
    "collection personal: data view row type is not a field",
  ])
    assert.ok(lines.includes(line), lines.join("\n"));
});

test("a preview's added times are one for each of its rows", () => {
  const spec = { ...copy(TO_DO_SPEC), preview: { today: "2026-11-15", records: { work: [{ what: "Standup" }] }, added: { work: ["2026-11-15T09:00:00+08:00", "2026-11-15T09:30:00+08:00"] } } };
  assert.ok(errorsOf(spec).includes("preview.added.work: one time for each of preview.records.work"));
  assert.ok(errorsOf({ ...spec, preview: { ...spec.preview, added: { work: ["yesterday"] } } }).includes("preview.added.work[0]: yesterday is not a time"));
});

test("revision 6: both templates' rows take a note, a few lines that may stay empty, shown in the preview when it has one", () => {
  const notes = (spec: TemplateSpec, table: string) => {
    const col = spec.collections.find((c) => c.key === table)!;
    return {
      field: col.fields.find((f) => f.key === "notes"),
      add: col.data?.add?.fields.find((f) => f.field === "notes"),
      view: col.data?.view?.rows.find((r) => "field" in r && r.field === "notes"),
    };
  };
  assert.ok(EXPENSES_V2.revision! >= 6);
  assert.ok(TO_DO_SPEC.revision! >= 6);
  const spend = notes(EXPENSES_V2, "expenses");
  assert.equal(spend.field?.type, "text");
  assert.deepEqual(spend.add, { field: "notes", label: "Note", placeholder: "What was it for?", max: 400, lines: 4 });
  assert.deepEqual(spend.view, { field: "notes", label: "Note" });
  for (const list of ["work", "personal"]) {
    const todo = notes(TO_DO_SPEC, list);
    assert.equal(todo.field?.type, "text");
    assert.deepEqual(todo.add, { field: "notes", label: "Notes", placeholder: "Add details", max: 400, lines: 4 });
    assert.deepEqual(todo.view, { field: "notes", label: "Notes" });
  }
  // Two sample spends and two sample to-dos carry one, so the field shows.
  assert.deepEqual(
    AINA_SPENDING.filter((r) => r.notes).map((r) => r.item),
    ["Teh tarik", "Chicken rice"],
  );
  const lim = limSample();
  assert.deepEqual(
    [...lim.work.rows, ...lim.personal.rows].filter((r) => r.notes).map((r) => r.what),
    ["Fix the login bug on Android", "Email Aisyah the pricing deck"],
  );
  // A text field's `lines` is a few, never one.
  const one = copy(TO_DO_SPEC);
  one.collections[0].data!.add!.fields.find((f) => f.field === "notes")!.lines = 1;
  assert.ok(errorsOf(one).length > 0);
});

test("revision 7 (round 45): previews are values, not label and value, with badges; notes come right after the title", () => {
  assert.ok(EXPENSES_V2.revision! >= 7);
  assert.ok(TO_DO_SPEC.revision! >= 7);
  const tableOf = (spec: TemplateSpec, key: string) => spec.collections.find((c) => c.key === key)!.data!;
  const spend = tableOf(EXPENSES_V2, "expenses");
  assert.deepEqual(spend.view, {
    title: "item",
    amount: "amount",
    rows: [{ field: "notes", label: "Note" }],
    badges: [{ field: "category" }],
    more: [{ logged: "date", label: "Day" }, { meta: "edited", label: "Last edited" }],
  });
  assert.deepEqual(spend.add!.fields.map((f) => f.field), ["item", "amount", "notes", "category"]);
  const income = tableOf(EXPENSES_V2, "income");
  assert.deepEqual([income.view!.rows, income.view!.badges, income.view!.more.map((m) => ("meta" in m ? m.meta : ""))], [[], [{ meta: "table", label: "Money in" }], ["", "added_by", "edited"]]);
  for (const list of ["work", "personal"]) {
    const todo = tableOf(TO_DO_SPEC, list);
    assert.deepEqual(todo.view!.rows, [{ field: "notes", label: "Notes" }]);
    assert.deepEqual(todo.view!.badges, [{ when: { date: "date", time: "time" }, label: "Due", none: "No due date" }]);
    assert.deepEqual(todo.view!.more, [{ meta: "table", label: "List" }, { field: "priority", label: "Priority", or: "normal" }, { meta: "added", label: "Added" }, { meta: "edited", label: "Last edited" }]);
    assert.deepEqual(todo.add!.fields.slice(0, 2).map((f) => f.field), ["what", "notes"]);
    assert.deepEqual(todo.columns.find((c) => "when" in c), { when: { date: "date", time: "time" }, label: "Due date" });
  }
  // No preview says where a row is saved any more.
  for (const spec of [EXPENSES_V2, TO_DO_SPEC])
    for (const c of spec.collections) {
      const view = c.data?.view;
      if (view) assert.ok(![...view.rows, ...(view.badges ?? []), ...view.more].some((r) => "meta" in r && r.meta === "saved_in"), c.key);
    }
  // A stored config carries it, so templates-upgrade's refresh brings an older app's preview and form up to it.
  const config = appConfigOf(TO_DO_SPEC) as { data: Record<string, { view: unknown }> };
  assert.deepEqual(config.data.work.view, tableOf(TO_DO_SPEC, "work").view);
});

test("round 97: every row's preview has one badge, the rest under View info", () => {
  // Founder: "always have one badge present at all times only. Todo: due time/date / Expenses: the category of spending".
  for (const spec of [EXPENSES_V2, TO_DO_SPEC])
    for (const c of spec.collections) if (c.data?.view) assert.equal(c.data.view.badges?.length, 1, c.key);
  const views = Object.fromEntries([...EXPENSES_V2.collections, ...TO_DO_SPEC.collections].filter((c) => c.data?.view).map((c) => [c.key, c.data!.view!]));
  assert.deepEqual(views.work.badges, [{ when: { date: "date", time: "time" }, label: "Due", none: "No due date" }]);
  assert.deepEqual(views.expenses.badges, [{ field: "category" }]);
  assert.deepEqual(views.income.badges, [{ meta: "table", label: "Money in" }]);
  // A spend's and money in's day, a to-do's list and priority, read (and in the editor changed) under View info.
  assert.deepEqual(views.expenses.more[0], { logged: "date", label: "Day" });
  assert.deepEqual(views.income.more[0], { logged: "date", label: "Day" });
  assert.deepEqual(views.personal.more.slice(0, 2), [{ meta: "table", label: "List" }, { field: "priority", label: "Priority", or: "normal" }]);
});

test("revision 9 (round 51): every to-do has a priority, Low, Normal or High, in place of Work's type", () => {
  assert.ok(TO_DO_SPEC.revision! >= 9);
  for (const list of ["work", "personal"]) {
    const table = TO_DO_SPEC.collections.find((c) => c.key === list)!;
    assert.deepEqual(table.fields.map((f) => f.key), ["what", "date", "time", "done", "notes", "priority"], list);
    const priority = table.fields.find((f) => f.key === "priority")!;
    assert.equal(priority.type, "select");
    assert.deepEqual(priority.options.choices!.map((c) => [c.value, c.label]), [["low", "Low"], ["normal", "Normal"], ["high", "High"]]);
    // The capture picks it from what was said: the field's context and its choices' say how.
    assert.match(priority.description, /High when said to be urgent, important, a priority or ASAP/);
    assert.match(priority.description, /else Normal/);
    assert.match(priority.options.choices!.find((c) => c.value === "high")!.description!, /urgent/);
    const data = table.data!;
    // Data: What, Priority (Normal for a to-do from before it), Due date, Done.
    assert.deepEqual(data.columns.map((c) => ("field" in c ? c.field : "when" in c ? "when" : "")), ["what", "priority", "when", "done"]);
    assert.deepEqual(data.columns[1], { field: "priority", or: "normal" });
    // The form: a Priority row after Notes, Normal for a new one.
    assert.deepEqual(data.add!.fields.map((f) => f.field), ["what", "notes", "priority", "date", "time"]);
    assert.equal(data.add!.fields[2].default, "normal");
    // The preview (round 97): under View info, "Priority: High", "Priority: Normal" (one from before it too) or "Low".
    assert.deepEqual(data.view!.more[1], { field: "priority", label: "Priority", or: "normal" });
  }
  // Work's type is gone from the spec; an app from before keeps it (templates-upgrade never removes a field).
  assert.ok(!TO_DO_SPEC.collections.some((c) => c.fields.some((f) => f.key === "type")));
  // A choice a column or a preview names must be one of its field's.
  const wrong = copy(TO_DO_SPEC);
  wrong.collections[0].data!.columns[1] = { field: "priority", or: "urgent" };
  wrong.collections[0].data!.view!.more[1] = { field: "priority", strong: "top" };
  const lines = errorsOf(wrong);
  assert.ok(lines.includes("collection work: data column or urgent is not a choice of priority"), lines.join("\n"));
  assert.ok(lines.includes("collection work: data view strong top is not a choice of priority"), lines.join("\n"));
  // The template page's third way to say it shows the priority being picked.
  assert.deepEqual(LIM_EXAMPLES, ["Dentist Thursday 3pm", "Email Aisyah the pricing deck by Friday", "Urgent: send the invoice today"]);
  // Lim's sample carries the board's priorities.
  const lim = limSample();
  assert.deepEqual(
    [...lim.work.rows, ...lim.personal.rows].filter((r) => r.priority === "high").map((r) => r.what),
    ["Investor call", "Fix the login bug on Android", "Review the pricing deck", "Ship the onboarding copy", "Send the invoice to Kedai Ali", "Pay the TNB bill", "Renew the road tax"],
  );
});
