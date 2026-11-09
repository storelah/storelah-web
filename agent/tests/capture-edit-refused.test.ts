/**
 * The mic only adds (the founder's decision of 10 Nov 2026; src/lib/ai/pipeline.ts, docs/architecture/capture-pipeline.md):
 * DECIDE asks whether an entry adds something or means to change what is already saved (the `intent` question), and a
 * capture that means a change ("change the rent to 1,500", "delete yesterday's coffee", "mark the dentist done") writes
 * nothing and is not held. It ends failed with `decision.editRefused` and EDIT_REFUSED, its view says `outcome:
 * "edit_refused"`, and its log reason is `edit_refused`. An entry that adds, or one the model is not sure means a
 * change, is filed as before.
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

const { EDIT_REFUSED } = await import("@storelah/shared/capture/held-reason");
const { failedCode } = await import("@/lib/ingest/capture-log");
const { buildQuestions } = await import("@/prompts/PROMPTS-INGEST-DATA/DECIDE/questions");

test("DECIDE asks whether the entry adds or changes, in the same request", () => {
  const q = buildQuestions([]);
  assert.deepEqual(Object.keys(q.intent.criteria), ["add", "change"]);
  assert.match(q.intent.instructions, /add something new to keep, or ask to change something the person already saved/);
  assert.match(JSON.stringify(q.intent.criteria.change), /delete yesterday's coffee/);
  assert.match(JSON.stringify(q.intent.criteria.add), /called the bank, done/);
});

test("a refused change is logged as edit_refused, never with its words", () => {
  assert.equal(failedCode(EDIT_REFUSED), "edit_refused");
});

describe("runCapture: the mic only adds (database)", { skip }, () => {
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
  type Models = Lib["pipeline"]["captureModels"];
  let real: Models;
  let extracted = 0;

  before(async () => {
    lib = await load();
    const { db, withTenant, t } = lib;
    const [tenant] = await db.insert(t.tenants).values({ name: "edit refused test" }).returning({ id: t.tenants.id });
    tenantId = tenant.id;
    await withTenant(tenantId, async (tx) => {
      const [app] = await tx.insert(t.apps).values({ tenantId, slug: `money-${randomUUID().slice(0, 8)}`, name: "Money", prompt: "money" }).returning({ id: t.apps.id });
      const [expenses] = await tx.insert(t.collections).values({ tenantId, appId: app.id, key: "expenses", label: "Expenses", description: "What I spend" }).returning({ id: t.collections.id });
      expensesId = expenses.id;
      await tx.insert(t.fields).values([
        { tenantId, collectionId: expenses.id, key: "item", label: "Item", description: "What was bought", type: "text", position: 0 },
        { tenantId, collectionId: expenses.id, key: "amount", label: "Amount", description: "How much it cost", type: "currency", options: { currency: "MYR" }, position: 1 },
      ]);
      await tx.insert(t.records).values({ tenantId, collectionId: expenses.id, data: { item: "coffee", amount: 9 }, source: "form" });
    });
    real = { ...lib.pipeline.captureModels };
  });

  after(async () => {
    Object.assign(lib.pipeline.captureModels, real);
    if (tenantId) await lib.db.delete(lib.t.tenants).where(lib.eq(lib.t.tenants.id, tenantId));
    await lib.db.$client.end();
  });

  /** DECIDE sure of Expenses, and of the intent: `change` with probability `edit`; EXTRACT reads coffee at RM 9. */
  function stub(edit: number) {
    extracted = 0;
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
    models.fieldContexts = async () => [];
  }
  const records = async () => (await lib.withTenant(tenantId, (tx) => tx.select({ id: lib.t.records.id }).from(lib.t.records).where(lib.eq(lib.t.records.collectionId, expensesId)))).length;
  const capture = (text: string) => lib.pipeline.runCapture({ tenantId, kind: "text", text });

  test("a capture meant to change or delete something writes nothing, holds nothing, and says the mic only adds", async () => {
    for (const text of ["delete yesterday's coffee", "change the coffee to 12 ringgit", "mark the coffee done"]) {
      lib.cache.rememberLastTable(tenantId, expensesId);
      stub(0.92);
      const before = await records();
      const { capture: cap } = await capture(text);
      assert.equal(cap.status, "failed", text);
      assert.equal(cap.error, EDIT_REFUSED, text);
      assert.deepEqual((cap.decision as Record<string, unknown>).editRefused, { p: 0.92 }, text);
      assert.deepEqual([cap.entries, cap.recordIds, cap.collectionId], [[], [], null], text);
      assert.equal(await records(), before, `${text}: no row written`);
      // Its view, as the dock reads it: the outcome, and no table to save it into.
      const view = (await lib.jobs.captureView(tenantId, cap.id))!;
      assert.deepEqual([view.outcome, view.capture.status, view.places], ["edit_refused", "failed", undefined], text);
    }
  });

  test("an entry that adds, or one not clearly a change, is filed as before", async () => {
    lib.cache.rememberLastTable(tenantId, expensesId);
    stub(0.1);
    const before = await records();
    const { capture: cap } = await capture("coffee 9 ringgit");
    assert.equal(cap.status, "saved", cap.error ?? "");
    assert.equal((cap.decision as Record<string, unknown>).editRefused, undefined);
    assert.equal(await records(), before + 1);
    assert.equal((await lib.jobs.captureView(tenantId, cap.id))!.outcome, null);
    // Under the bar (CAPTURE_EDIT_REFUSE_AT, 0.6): not refused.
    lib.cache.rememberLastTable(tenantId, expensesId);
    stub(0.5);
    assert.notEqual((await capture("coffee 9 ringgit, done")).capture.error, EDIT_REFUSED);
    assert.ok(extracted > 0);
  });
});
