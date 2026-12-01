/**
 * Changing an entry by voice (round 76; founder, 1 Dec; src/lib/ai/pipeline.ts changeEntry, findEntry,
 * src/lib/ingest/change.ts). A preview's "Change by voice" carries its entry (recordId); the dock mic's change finds it
 * (DECIDE's `intent` question, then PICK among the person's recent entries, the newest of several). CHANGE reads only
 * the fields to change, values only (never done or delete); a new number the words never said is held back; the speech
 * writer applies it (a locked table's row is proposed, never written: `change_locked`; the dock mic is offered every
 * locked table's rows, which DECIDE never ranks), and an upgraded Plan's old
 * percent (`keep`) is never shown to the model, so a change of the plan sets its amount (`save`). The capture ends saved with
 * `decision.changed` and no table of its own, so memory never learns from it. An AI client's log_entry still only adds
 * (EDIT_REFUSED). An entry that adds is filed as before.
 *
 * The model calls are stood in for (pipeline.ts captureModels): no network. The pipeline part needs a migrated
 * throwaway Postgres (TEST_DATABASE_URL, see tenant-isolation.test.ts) and is skipped without one.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
process.env.DATABASE_URL = url ?? process.env.DATABASE_URL ?? "postgres://unused@127.0.0.1:1/unused";
process.env.DASHSCOPE_API_KEY ??= "test-key-unused";
process.env.CAPTURE_LOG = "off";

const { CHANGE_REFUSED, EDIT_REFUSED } = await import("@storelah/shared/capture/held-reason");
const { failedCode } = await import("@/lib/ingest/capture-log");
const { buildQuestions } = await import("@/prompts/PROMPTS-INGEST-DATA/DECIDE/questions");
const change = await import("@/lib/ingest/change");

test("DECIDE asks whether the entry adds or changes, in the same request", () => {
  const q = buildQuestions([]);
  assert.deepEqual(Object.keys(q.intent.criteria), ["add", "change"]);
  assert.match(q.intent.instructions, /add something new to keep, or ask to change something the person already saved/);
  assert.match(JSON.stringify(q.intent.criteria.change), /delete yesterday's coffee/);
  assert.match(JSON.stringify(q.intent.criteria.add), /called the bank, done/);
});

test("a refused change is logged as edit_refused, never with its words", () => {
  assert.equal(failedCode(EDIT_REFUSED), "edit_refused");
  assert.equal(failedCode(CHANGE_REFUSED.notFound), "change_refused:notFound");
});

type F = Parameters<typeof change.changedValues>[0][number];
const field = (key: string, type: string, extra: Partial<F> = {}) => ({ key, label: key[0].toUpperCase() + key.slice(1), description: `The ${key}`, type, options: {}, ...extra }) as unknown as F;
const spend = [field("item", "text"), field("amount", "currency"), field("category", "select", { options: { choices: [{ value: "food", label: "Food" }, { value: "transport", label: "Transport" }] } } as Partial<F>), field("date", "date"), field("done", "boolean"), field("place", "location")];

test("a spoken change sets values only: never a yes/no field (done) or a place", () => {
  assert.deepEqual(spend.filter(change.changeable).map((f) => f.key), ["item", "amount", "category", "date"]);
  const req = change.changeRequest({ label: "Expenses", description: "What I spend", fields: spend }, { item: "Chicken rice", amount: 12 }, ["chicken rice 12"], "change the chicken rice to 15", "2026-12-01T09:00:00+08:00", { currency: "MYR", locale: "en-MY" });
  const props = (req.schema as { properties: { changes: { properties: Record<string, unknown> } } }).properties.changes.properties;
  assert.deepEqual(Object.keys(props), ["item", "amount", "category", "date"]);
  // The entry, what was said about it before (context only) and the new words; rules only, no example.
  assert.match(req.prompt, /The entry now:\n- item: "Chicken rice"\n- amount: 12/);
  assert.match(req.prompt, /Said about this entry before \(context only, never a value\):\n- """chicken rice 12"""/);
  assert.match(req.prompt, /The change: """change the chicken rice to 15"""/);
  assert.match(req.system, /Return only the fields the person asks to change/);
  assert.doesNotMatch(req.system + req.prompt, /e\.g\.|for example|Example/i);
});

test("CHANGE's answer: only fields that really change, never a cleared one, and a new number must have been said", () => {
  const entry = { item: "Chicken rice", amount: 12, category: "food", date: "2026-11-30" };
  const said = (n: number) => ({ candidates: [{ key: "c0", role: "amount" as const, value: n, text: String(n), span: [0, 1] as [number, number] }] });
  const ok = change.changedValues(spend, entry, { amount: 15, item: "Chicken rice", category: null, done: true }, "change the chicken rice to 15", said(15));
  assert.deepEqual(ok, { before: { amount: 12 }, after: { amount: 15 }, unsaid: [] });
  // The model's number is not one the words said: listed, held back by the caller, never rewritten.
  const off = change.changedValues(spend, entry, { amount: 18 }, "change the chicken rice to fifteen", said(15));
  assert.deepEqual(off, { before: { amount: 12 }, after: { amount: 18 }, unsaid: ["amount"] });
  // Its digits as written count too ("RM15"), and a text change needs no number.
  assert.equal(change.saidNumber(15, "make it RM15", { candidates: [] }), true);
  assert.equal(change.saidNumber(1.5, "make it 15", { candidates: [] }), false);
  assert.deepEqual(change.changedValues(spend, entry, { item: "Nasi ayam" }, "it was nasi ayam", { candidates: [] }).after, { item: "Nasi ayam" });
  assert.deepEqual(change.changedValues(spend, entry, {}, "mark it done", { candidates: [] }).after, {});
});

test("PICK sees each candidate under a short key, and only keys from its list are taken, the newest of several", () => {
  const at = (d: string) => new Date(`${d}T09:00:00Z`);
  const cands = [
    { id: "a", collectionId: "c", table: "Expenses", app: "Expenses", createdAt: at("2026-11-28"), data: { item: "Chicken rice", amount: 12 }, fields: spend },
    { id: "b", collectionId: "c", table: "Expenses", app: "Expenses", createdAt: at("2026-11-30"), data: { item: "Chicken rice", amount: 11 }, fields: spend },
    { id: "c", collectionId: "c", table: "Expenses", app: "Expenses", createdAt: at("2026-11-29"), data: { item: "Coffee", amount: 9 }, fields: spend },
  ];
  const req = change.pickRequest(cands, "change the chicken rice to 15");
  assert.deepEqual(req.keys, ["e1", "e2", "e3"]);
  assert.match(req.prompt, /- e2: Expenses › Expenses, added 2026-11-30: Item: Chicken rice; Amount: 11/);
  assert.deepEqual((req.schema as { properties: { matches: { items: { enum: string[] } } } }).properties.matches.items.enum, ["e1", "e2", "e3"]);
  assert.equal(change.pickedEntry(cands, ["e1", "e2"])?.id, "b");
  assert.equal(change.pickedEntry(cands, ["e9", "x"]), null);
  assert.equal(change.pickedEntry(cands, []), null);
});

test("an upgraded Plan's old percent (`keep`) is never shown to CHANGE or PICK; other tables keep every field", async () => {
  const { modelFields } = await import("@/lib/money/store");
  const engine = { kind: "pay_month_money", tables: { spending: "spending", moneyIn: "income", commitments: "commitments", plan: "plan" } };
  const fields = [field("from", "date"), field("keep", "number"), field("save", "currency")];
  const plan = { key: "plan", app: { config: { engine } }, fields };
  assert.deepEqual(modelFields(plan).map((f) => f.key), ["from", "save"]);
  // Only the engine's plan: a table of another key, or an app with no engine, is shown whole.
  assert.deepEqual(modelFields({ ...plan, key: "commitments" }).map((f) => f.key), ["from", "keep", "save"]);
  assert.deepEqual(modelFields({ ...plan, app: { config: {} } }).map((f) => f.key), ["from", "keep", "save"]);
  const req = change.pickRequest([{ id: "p", collectionId: "c", table: "Plan", app: "Expenses", createdAt: new Date("2026-10-25T01:00:00Z"), data: { from: "2026-10-25", keep: 20, save: 510 }, fields: modelFields(plan) }], "save 600 a month");
  assert.match(req.prompt, /- e1: Expenses › Plan, added 2026-10-25: From: 2026-10-25; Save: 510/);
  assert.doesNotMatch(req.prompt, /keep/i);
});

describe("runCapture: changing an entry by voice (database)", { skip }, () => {
  type Lib = Awaited<ReturnType<typeof load>>;
  async function load() {
    const [{ db, withTenant }, t, drizzle, pipeline, cache, jobs] = await Promise.all([
      import("@/lib/db/client"),
      import("@/lib/db/schema"),
      import("drizzle-orm"),
      import("@/lib/ai/pipeline"),
      import("@/lib/ingest/schema-cache"),
      import("@/lib/ingest/capture-jobs"),
    ]);
    return { db, withTenant, t, ...drizzle, pipeline, cache, jobs };
  }
  let lib: Lib;
  let tenantId: string;
  let expensesId: string;
  let lockedId: string;
  let coffeeId: string;
  let rentId: string;
  let salaryId: string;
  let planTableId: string;
  let planRowId: string;
  type Models = Lib["pipeline"]["captureModels"];
  let real: Models;
  let extracted = 0;
  let picked: string[] = [];
  let changeFields: string[] = [];

  before(async () => {
    lib = await load();
    const { db, withTenant, t } = lib;
    const [tenant] = await db.insert(t.tenants).values({ name: "change by voice test" }).returning({ id: t.tenants.id });
    tenantId = tenant.id;
    await withTenant(tenantId, async (tx) => {
      const [app] = await tx.insert(t.apps).values({ tenantId, slug: `money-${randomUUID().slice(0, 8)}`, name: "Money", prompt: "money" }).returning({ id: t.apps.id });
      const [expenses] = await tx.insert(t.collections).values({ tenantId, appId: app.id, key: "expenses", label: "Expenses", description: "What I spend" }).returning({ id: t.collections.id });
      const [commitments] = await tx
        .insert(t.collections)
        .values({ tenantId, appId: app.id, key: "commitments", label: "Commitments", description: "What goes out every month", writePolicy: "locked", schemaLocked: true })
        .returning({ id: t.collections.id });
      expensesId = expenses.id;
      lockedId = commitments.id;
      await tx.insert(t.fields).values([
        { tenantId, collectionId: expenses.id, key: "item", label: "Item", description: "What was bought", type: "text", position: 0 },
        { tenantId, collectionId: expenses.id, key: "amount", label: "Amount", description: "How much it cost", type: "currency", options: { currency: "MYR" }, position: 1 },
        { tenantId, collectionId: commitments.id, key: "what", label: "What", description: "The commitment", type: "text", position: 0 },
        { tenantId, collectionId: commitments.id, key: "amount", label: "Amount", description: "Each month", type: "currency", options: { currency: "MYR" }, position: 1 },
      ]);
      const [coffee] = await tx.insert(t.records).values({ tenantId, collectionId: expenses.id, data: { item: "coffee", amount: 9 }, source: "form" }).returning({ id: t.records.id });
      const [salary] = await tx.insert(t.records).values({ tenantId, collectionId: expenses.id, data: { item: "salary top-up", amount: 50 }, source: "app" }).returning({ id: t.records.id });
      const [rent] = await tx.insert(t.records).values({ tenantId, collectionId: commitments.id, data: { what: "Rent", amount: 800 }, source: "app" }).returning({ id: t.records.id });
      coffeeId = coffee.id;
      salaryId = salary.id;
      rentId = rent.id;
      // An Expenses app upgraded to revision 10: its locked Plan keeps the old share (`keep`, percent) beside `save`.
      const engine = { kind: "pay_month_money", tables: { spending: "spending", moneyIn: "income", commitments: "commitments", plan: "plan" } };
      const [exp] = await tx.insert(t.apps).values({ tenantId, slug: `expenses-${randomUUID().slice(0, 8)}`, name: "Expenses", prompt: "expenses", config: { engine } }).returning({ id: t.apps.id });
      const [plan] = await tx
        .insert(t.collections)
        .values({ tenantId, appId: exp.id, key: "plan", label: "Plan", description: "How much to save each month, from a pay month on.", writePolicy: "locked", schemaLocked: true })
        .returning({ id: t.collections.id });
      planTableId = plan.id;
      await tx.insert(t.fields).values([
        { tenantId, collectionId: plan.id, key: "from", label: "From", description: "The pay month it starts in", type: "date", position: 0 },
        { tenantId, collectionId: plan.id, key: "keep", label: "Keep", description: "Share of what's left after commitments to keep, in percent", type: "number", position: 1 },
        { tenantId, collectionId: plan.id, key: "save", label: "Savings", description: "How much is saved each month, in ringgit", type: "currency", options: { currency: "MYR" }, position: 2 },
      ]);
      const [row] = await tx.insert(t.records).values({ tenantId, collectionId: plan.id, data: { from: "2026-10-25", keep: 20, save: 510 }, source: "app" }).returning({ id: t.records.id });
      planRowId = row.id;
      // The app's own rows and its locked table are the app's to write (records_write_guard).
    }, { actor: "app" });
    lib.cache.invalidateTenantSchema(tenantId);
    real = { ...lib.pipeline.captureModels };
  });

  after(async () => {
    Object.assign(lib.pipeline.captureModels, real);
    if (tenantId) await lib.db.delete(lib.t.tenants).where(lib.eq(lib.t.tenants.id, tenantId));
    await lib.db.$client.end();
  });

  /** DECIDE sure of Expenses and of the intent (`change` with probability `edit`); PICK and CHANGE as given. */
  function stub(edit: number, changes: Record<string, unknown> = {}, matches: () => string[] = () => ["e1"]) {
    extracted = 0;
    picked = [];
    const models = lib.pipeline.captureModels;
    models.decide = async (_transcript, apps) => {
      const tables = apps.flatMap((a) => a.tables);
      const key = tables.find((x) => x.col.id === expensesId)!.key;
      const route = Object.fromEntries([...tables.map((x) => [x.key, x.key === key ? 0.97 : 0.01] as const), ["none_of_these", 0.01]]);
      const intent = { add: 1 - edit, change: edit };
      return {
        answers: {
          route: { choice: key, probabilities: route, confidence: 0.97 },
          intent: { choice: edit >= 0.5 ? "change" : "add", probabilities: intent, confidence: Math.max(edit, 1 - edit) },
        },
        model: "jev-stub",
        ms: 1,
      };
    };
    models.extract = async () => {
      extracted += 1;
      return { entries: [{ item: "coffee", amount: 9 }], ms: 3, attempts: 1 };
    };
    models.pick = async (_t, candidates) => {
      picked = candidates.map((c) => c.id);
      return { matches: matches() };
    };
    models.change = async (_t, table) => {
      changeFields = table.fields.map((f) => f.key);
      return { changes };
    };
    models.fieldContexts = async () => [];
  }
  const rowOf = async (id: string) => (await lib.withTenant(tenantId, (tx) => tx.select({ data: lib.t.records.data }).from(lib.t.records).where(lib.eq(lib.t.records.id, id))))[0]?.data as Record<string, unknown>;
  const count = async () => (await lib.withTenant(tenantId, (tx) => tx.select({ id: lib.t.records.id }).from(lib.t.records).where(lib.eq(lib.t.records.collectionId, expensesId)))).length;
  const capture = (text: string, extra: { recordId?: string; source?: string } = {}) => lib.pipeline.runCapture({ tenantId, kind: "text", text, ...extra });

  test("a preview's change: only what was said changes, saved with before and after and no table of its own", async () => {
    stub(0, { amount: 12 });
    const before = await count();
    const { capture: cap } = await capture("make it 12", { recordId: coffeeId });
    assert.equal(cap.status, "saved", cap.error ?? "");
    assert.deepEqual([cap.collectionId, cap.recordIds, cap.recordId], [null, [], coffeeId]);
    const changed = (cap.decision as { changed: Record<string, unknown> }).changed;
    assert.deepEqual([changed.before, changed.after, changed.applied, changed.name], [{ amount: 9 }, { amount: 12 }, true, "coffee"]);
    assert.deepEqual(await rowOf(coffeeId), { item: "coffee", amount: 12 });
    assert.equal(await count(), before, "nothing added");
    const view = (await lib.jobs.captureView(tenantId, cap.id))!;
    assert.deepEqual([view.outcome, (view.changed as { after: unknown }).after], ["changed", { amount: 12 }]);
    assert.equal(extracted, 0, "no EXTRACT for a change");
  });

  test("a number never said is held back; ticking off or deleting is not a value", async () => {
    stub(0, { amount: 20 });
    const held = (await capture("make it twelve", { recordId: coffeeId })).capture;
    assert.deepEqual([held.status, held.error], ["failed", CHANGE_REFUSED.unsaid]);
    stub(0, {});
    const done = (await capture("mark it done", { recordId: coffeeId })).capture;
    assert.deepEqual([done.status, done.error], ["failed", CHANGE_REFUSED.valuesOnly]);
    assert.deepEqual(await rowOf(coffeeId), { item: "coffee", amount: 12 });
  });

  test("the dock mic's change finds its entry (only ids it was shown), and refuses when none matches", async () => {
    lib.cache.rememberLastTable(tenantId, expensesId);
    stub(0.92, { amount: 7 }, () => ["e1"]);
    const { capture: cap } = await capture("change the coffee to 7");
    assert.equal(cap.status, "saved", cap.error ?? "");
    assert.ok(picked.includes(coffeeId));
    assert.equal((cap.decision as { changed: { recordId: string } }).changed.recordId, picked[0]);
    stub(0.92, { amount: 7 }, () => ["e99"]);
    const none = (await capture("change the tea to 7")).capture;
    assert.deepEqual([none.status, none.error], ["failed", CHANGE_REFUSED.notFound]);
  });

  test("the dock mic's change aimed at a locked number is offered its row in any words, and ends in its Change step", async () => {
    // DECIDE ranks only the open tables (captureScopes), and no word here is in a row: the commitment and the plan are
    // offered all the same, after the open tables' rows. PICK's choice of one is proposed (`change_locked`), never written.
    lib.cache.rememberLastTable(tenantId, expensesId);
    const keyOf = (id: string) => `e${picked.indexOf(id) + 1}`;
    stub(0.92, { amount: 900 }, () => [keyOf(rentId)]);
    const rent = (await capture("my house payment is 900 now")).capture;
    assert.ok(picked.includes(rentId) && picked.includes(planRowId), "both locked tables' rows are shown");
    assert.ok(picked.indexOf(coffeeId) >= 0 && picked.indexOf(coffeeId) < picked.indexOf(rentId), "after the open tables' rows");
    assert.equal(rent.status, "failed", rent.error ?? "");
    const changed = (rent.decision as { changed: Record<string, unknown> }).changed;
    assert.deepEqual([changed.recordId, changed.applied, changed.after, changed.collectionId], [rentId, false, { amount: 900 }, lockedId]);
    assert.equal((await lib.jobs.captureView(tenantId, rent.id))!.outcome, "change_locked");
    assert.deepEqual(await rowOf(rentId), { what: "Rent", amount: 800 });

    lib.cache.rememberLastTable(tenantId, expensesId);
    stub(0.92, { save: 600 }, () => [keyOf(planRowId)]);
    const plan = (await capture("put aside 600 every month")).capture;
    assert.equal(plan.status, "failed", plan.error ?? "");
    const saved = (plan.decision as { changed: Record<string, unknown> }).changed;
    assert.deepEqual([saved.recordId, saved.applied, saved.before, saved.after, saved.collectionId], [planRowId, false, { save: 510 }, { save: 600 }, planTableId]);
    assert.equal((await lib.jobs.captureView(tenantId, plan.id))!.outcome, "change_locked");
    assert.deepEqual(await rowOf(planRowId), { from: "2026-10-25", keep: 20, save: 510 });
  });

  test("an app's own row is refused by the write policy; a locked table's row is proposed, never written", async () => {
    stub(0, { amount: 60 });
    const app = (await capture("make it 60", { recordId: salaryId })).capture;
    assert.equal(app.status, "failed");
    assert.equal((app.decision as { changeRefused: { reason: string } }).changeRefused.reason, "policy");
    stub(0, { amount: 900 });
    const rent = (await capture("change my rent to 900", { recordId: rentId })).capture;
    assert.equal(rent.status, "failed");
    const changed = (rent.decision as { changed: Record<string, unknown> }).changed;
    assert.deepEqual([changed.applied, changed.after, changed.collectionId], [false, { amount: 900 }, lockedId]);
    assert.deepEqual(await rowOf(rentId), { what: "Rent", amount: 800 });
    assert.equal((await lib.jobs.captureView(tenantId, rent.id))!.outcome, "change_locked");
  });

  test("a spoken change of the plan sets its amount in ringgit, never the old percent", async () => {
    // The model is never shown `keep`, so even an answer that names it changes only `save`.
    stub(0, { save: 600, keep: 25 });
    const plan = (await capture("save RM600 a month instead", { recordId: planRowId })).capture;
    assert.equal(plan.status, "failed");
    assert.deepEqual(changeFields, ["from", "save"]);
    const changed = (plan.decision as { changed: Record<string, unknown> }).changed;
    assert.deepEqual([changed.applied, changed.before, changed.after, changed.collectionId], [false, { save: 510 }, { save: 600 }, planTableId]);
    assert.equal((await lib.jobs.captureView(tenantId, plan.id))!.outcome, "change_locked");
    assert.deepEqual(await rowOf(planRowId), { from: "2026-10-25", keep: 20, save: 510 });
  });

  test("an AI client's log_entry still only adds; an entry that adds is filed as before", async () => {
    lib.cache.rememberLastTable(tenantId, expensesId);
    stub(0.92);
    const mcp = (await capture("change the coffee to 12 ringgit", { source: "mcp" })).capture;
    assert.deepEqual([mcp.status, mcp.error], ["failed", EDIT_REFUSED]);
    lib.cache.rememberLastTable(tenantId, expensesId);
    stub(0.1);
    const before = await count();
    const added = (await capture("coffee 9 ringgit")).capture;
    assert.equal(added.status, "saved", added.error ?? "");
    assert.equal(await count(), before + 1);
    assert.ok(extracted > 0);
  });
});
