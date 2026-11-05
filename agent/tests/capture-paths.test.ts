/**
 * Speech never files on a locked table (docs/architecture/template-foundation.md section 5, Capture): a capture is never
 * decided, filed or held there (src/lib/ingest/plan.ts captureScopes), a held capture can't be confirmed into one and
 * isn't offered one (src/lib/ai/pipeline.ts confirmCapture, src/lib/ingest/capture-jobs.ts captureView), and the voice
 * agent neither lists one nor writes or moves into one (agent/db/schema.ts, agent/db/write.ts), in words. A voice change
 * checks only the values it changes, so renaming an entry keeps a −200 the field's rule would not take from speech.
 * Signed amounts (registry/validate.ts `signed`): a person types the −200 into the table's signed amount, speech's minus
 * never stores a negative, and speech can still change another value of a negative row.
 *
 * The model calls are stood in for (pipeline.ts captureModels): no network. The database part needs a migrated
 * throwaway Postgres (TEST_DATABASE_URL, see tenant-isolation.test.ts) and is skipped without one.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { LOCKED_TABLE_REASON } from "@storelah/shared/records/write-policy";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
process.env.DATABASE_URL = url ?? process.env.DATABASE_URL ?? "postgres://unused@127.0.0.1:1/unused";
process.env.DASHSCOPE_API_KEY ??= "test-key-unused";
process.env.CAPTURE_LOG = "off";

const { patchedValues } = await import("../db/write");

type Row = Record<string, unknown>;
const field = (key: string, type: string, options: Row = {}) => ({ key, type, options, required: false }) as never;
const SPENDING_FIELDS = [field("item", "text"), field("amount", "currency"), field("date", "date")];

describe("a spoken change", () => {
  test("checks only the values it changes and keeps the rest as stored, a −200 too", () => {
    const stored = { item: "Unpaid leave", amount: -200, date: "2026-11-02" };
    assert.deepEqual(patchedValues(SPENDING_FIELDS, stored, { item: "Leave" }), { data: { item: "Leave", amount: -200, date: "2026-11-02" }, dropped: [] });
  });

  test("a value its field won't take is dropped and the stored one kept; unknown keys are dropped", () => {
    const stored = { item: "Lunch", amount: 12, date: "2026-11-02" };
    assert.deepEqual(patchedValues(SPENDING_FIELDS, stored, { amount: -5, colour: "red" }), { data: stored, dropped: ["amount", "colour"] });
    assert.deepEqual(patchedValues(SPENDING_FIELDS, stored, { amount: "15" }), { data: { ...stored, amount: 15 }, dropped: [] });
  });

  test("a value can be cleared, a column taken away is left behind, and an entry left with nothing is no change", () => {
    assert.deepEqual(patchedValues(SPENDING_FIELDS, { item: "Lunch", amount: 12, gone: 1 }, { item: null }), { data: { item: null, amount: 12, date: null }, dropped: ["item"] });
    assert.equal(patchedValues(SPENDING_FIELDS, { item: "Lunch" }, { item: "" }), null);
  });
});

async function load() {
  const [client, t, drizzle, pipeline, jobs, apps, cache, limits, agentWrite, agentSchema, create, change] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/ai/pipeline"),
    import("@/lib/ingest/capture-jobs"),
    import("@/lib/apps"),
    import("@/lib/ingest/schema-cache"),
    import("@/lib/record-limits"),
    import("../db/write"),
    import("../db/schema"),
    import("@/lib/record-create"),
    import("@/lib/record-change"),
  ]);
  return { ...client, t, ...drizzle, pipeline, jobs, apps, cache, limits, agent: { ...agentWrite, ...agentSchema }, ...create, ...change };
}
type Lib = Awaited<ReturnType<typeof load>>;

describe("capture and a locked table", { skip }, () => {
  let lib: Lib;
  let tenantId: string;
  let appId: string;
  let plan: string;
  let spending: string;
  let notes: string;
  /** In Spending: a −200 a person typed, which no speech could store. */
  let negative: string;
  /** In Notes. */
  let note: string;
  /** The tables DECIDE was offered, per capture. */
  let offered: string[][];

  const rowsIn = async (collectionId: string) => (await lib.db.select({ id: lib.t.records.id }).from(lib.t.records).where(lib.eq(lib.t.records.collectionId, collectionId))).length;
  const record = async (id: string) => (await lib.db.select().from(lib.t.records).where(lib.eq(lib.t.records.id, id)))[0];
  const tableCtx = async (collectionId: string) => (await lib.agent.loadSchema(tenantId, { requireAmount: false })).tables.find((x) => x.collectionId === collectionId);

  before(async () => {
    lib = await load();
    const { db, withTenant, t } = lib;
    const [tenant] = await db.insert(t.tenants).values({ name: "capture paths test" }).returning({ id: t.tenants.id });
    tenantId = tenant.id;
    await withTenant(
      tenantId,
      async (tx) => {
        const [app] = await tx.insert(t.apps).values({ tenantId, slug: `money-${randomUUID().slice(0, 8)}`, name: "Money", prompt: "money" }).returning({ id: t.apps.id });
        appId = app.id;
        const tables = await tx
          .insert(t.collections)
          .values([
            { tenantId, appId, key: "plan", label: "Plan", description: "What I plan to spend", writePolicy: "locked", schemaLocked: true, position: 0 },
            { tenantId, appId, key: "spending", label: "Spending", description: "What I spend", dateFieldKey: "date", signedFieldKey: "amount", position: 1 },
            { tenantId, appId, key: "notes", label: "Notes", description: "Things to remember", position: 2 },
          ])
          .returning({ id: t.collections.id, key: t.collections.key });
        [plan, spending, notes] = ["plan", "spending", "notes"].map((key) => tables.find((c) => c.key === key)!.id);
        await tx.insert(t.fields).values([
          { tenantId, collectionId: plan, key: "item", label: "Item", description: "What it is for", type: "text", position: 0 },
          { tenantId, collectionId: plan, key: "amount", label: "Amount", description: "How much", type: "currency", options: { currency: "MYR" }, position: 1 },
          { tenantId, collectionId: spending, key: "item", label: "Item", description: "What was bought", type: "text", position: 0 },
          { tenantId, collectionId: spending, key: "amount", label: "Amount", description: "How much it cost", type: "currency", options: { currency: "MYR" }, position: 1 },
          { tenantId, collectionId: spending, key: "date", label: "Date", description: "When it was bought", type: "date", position: 2 },
          { tenantId, collectionId: notes, key: "text", label: "Text", description: "The note", type: "text", position: 0 },
        ]);
        const [row] = await tx.insert(t.records).values({ tenantId, collectionId: notes, data: { text: "Lunch with Ana" }, source: "voice" }).returning({ id: t.records.id });
        note = row.id;
      },
      { actor: "app" },
    );
    const typed = await lib.createRecord(tenantId, spending, { item: "Unpaid leave", amount: -200, date: "2026-11-02" }, "form", "person");
    assert.ok(typed?.ok, "a person types a negative into the signed amount");
    negative = typed.id;
    lib.cache.invalidateTenantSchema(tenantId);
    const models = lib.pipeline.captureModels;
    models.decide = async (_transcript, apps) => {
      const tables = apps.flatMap((a) => a.tables);
      offered.push(tables.map((x) => x.col.id));
      // Sure of Plan when it is offered, as a capture that names it would be; else of Spending.
      const winner = tables.find((x) => x.col.id === plan) ?? tables.find((x) => x.col.id === spending);
      const probabilities = Object.fromEntries([...tables.map((x) => [x.key, x === winner ? 0.97 : 0.01] as const), ["none_of_these", 0.01]]);
      return { answers: { route: { choice: winner?.key ?? "none_of_these", probabilities, confidence: 0.97 } }, model: "jev-stub", ms: 1 };
    };
    models.extract = async () => ({ entries: [{ item: "groceries", amount: 300 }], ms: 1, attempts: 1 });
    models.fieldContexts = async () => assert.fail("every field has a context");
  });

  after(async () => {
    if (!lib) return;
    if (tenantId) await lib.db.delete(lib.t.tenants).where(lib.eq(lib.t.tenants.id, tenantId));
    await lib.db.$client.end();
  });

  test("a capture inside the app is never offered or filed on the locked table", async () => {
    offered = [];
    const { capture } = await lib.pipeline.runCapture({ tenantId, kind: "text", text: "Plan three hundred for groceries", appId });
    assert.ok(offered.length > 0 && offered.every((ids) => !ids.includes(plan)), "DECIDE never sees Plan");
    assert.equal(capture.status, "saved");
    assert.equal(capture.collectionId, spending);
    assert.equal(await rowsIn(plan), 0);
  });

  test("a held capture isn't offered the locked table, and confirming into it is refused in words", async () => {
    const [held] = await lib.withTenant(tenantId, (tx) =>
      tx.insert(lib.t.captures).values({ tenantId, kind: "text", transcript: "groceries 300", status: "needs_confirmation", collectionId: spending, entries: [{ item: "groceries", amount: 300 }] }).returning({ id: lib.t.captures.id }),
    );
    const view = await lib.jobs.captureView(tenantId, held.id);
    const places = (view?.places ?? []).map((p) => p.collectionId);
    assert.ok(places.includes(spending) && places.includes(notes));
    assert.ok(!places.includes(plan), "the picker never lists Plan");

    const r = await lib.pipeline.confirmCapture(tenantId, held.id, [{ item: "groceries", amount: 300 }], plan);
    assert.deepEqual(r, { ok: false, errors: [LOCKED_TABLE_REASON] });
    assert.equal(await rowsIn(plan), 0);
    const [still] = await lib.db.select({ status: lib.t.captures.status }).from(lib.t.captures).where(lib.eq(lib.t.captures.id, held.id));
    assert.equal(still.status, "needs_confirmation", "still held, to save somewhere open");

    const saved = await lib.pipeline.confirmCapture(tenantId, held.id, [{ item: "groceries", amount: 300 }], spending);
    assert.equal(saved.ok, true);
  });

  test("the voice agent's list leaves the locked table out", async () => {
    const tables = (await lib.agent.loadSchema(tenantId, { requireAmount: false })).tables.map((x) => x.collectionId);
    assert.deepEqual(tables.sort(), [spending, notes].sort());
  });

  test("the voice agent moves between open tables, and is refused a locked one in words", async () => {
    const toSpending = (await tableCtx(spending))!;
    const moved = await lib.agent.moveRecord(tenantId, note, spending, toSpending);
    assert.equal(moved?.fromCollectionId, notes);
    assert.equal((await record(note)).collectionId, spending);

    const fields = await lib.db.select().from(lib.t.fields).where(lib.eq(lib.t.fields.collectionId, plan));
    const toPlan = { collectionId: plan, collectionKey: "plan", label: "Plan", fields, app: { id: appId, name: "Money" } } as unknown as NonNullable<typeof toSpending>;
    await assert.rejects(lib.agent.moveRecord(tenantId, note, plan, toPlan), (e) => lib.limits.limitErrorMessage(e) === LOCKED_TABLE_REASON && e instanceof lib.limits.WriteRefusedError);
    await assert.rejects(
      lib.agent.writeRecord({ tenantId, sessionId: randomUUID(), turnId: randomUUID(), table: toPlan, data: { item: "groceries", amount: 300 }, source: "voice", transcript: "plan groceries", routeInfo: {}, confidence: 1, timings: {} }),
      (e) => e instanceof lib.limits.WriteRefusedError && e.message === LOCKED_TABLE_REASON,
    );
    assert.equal((await record(note)).collectionId, spending, "where it was");
    assert.equal(await rowsIn(plan), 0);
  });

  test("a person and Claude store a negative only in the signed amount, and keep it when editing another value", async () => {
    assert.deepEqual((await record(negative)).data, { item: "Unpaid leave", amount: -200, date: "2026-11-02" });
    const byClaude = await lib.createRecord(tenantId, spending, { item: "Refund", amount: "-15.5" }, "mcp", "claude");
    assert.ok(byClaude?.ok);
    assert.equal((await record(byClaude.id)).data.amount, -15.5);
    // Plan's amount is no signed amount, and a locked table refuses a person before that.
    const fields = await lib.db.select().from(lib.t.fields).where(lib.eq(lib.t.fields.collectionId, spending));
    const unsigned = await lib.withTenant(tenantId, async (tx) => {
      const [c] = await tx.insert(lib.t.collections).values({ tenantId, appId, key: "bills", label: "Bills", description: "Bills", position: 3 }).returning({ id: lib.t.collections.id });
      await tx.insert(lib.t.fields).values(fields.map(({ key, label, description, type, options, position }) => ({ tenantId, collectionId: c.id, key, label, description, type, options, position })));
      return c.id;
    });
    assert.deepEqual(await lib.createRecord(tenantId, unsigned, { item: "Fee", amount: -1 }, "form", "person"), { ok: false, errors: ["/amount must be >= 0"] });

    const edited = await lib.changeRecord(tenantId, byClaude.id, { item: "Refund from Ana" }, "person");
    assert.deepEqual(edited, { ok: true, id: byClaude.id });
    assert.deepEqual((await record(byClaude.id)).data, { item: "Refund from Ana", amount: -15.5, date: null });
    assert.deepEqual(await lib.changeRecord(tenantId, byClaude.id, { amount: -20 }, "claude"), { ok: true, id: byClaude.id });
    assert.equal((await record(byClaude.id)).data.amount, -20);
    await lib.db.delete(lib.t.collections).where(lib.eq(lib.t.collections.id, unsigned));
  });

  test("speech's minus stores no negative", async () => {
    lib.cache.invalidateTenantSchema(tenantId);
    const models = lib.pipeline.captureModels;
    const extract = models.extract;
    models.extract = async () => ({ entries: [{ item: "unpaid leave", amount: -300 }], ms: 1, attempts: 1 });
    try {
      const { capture } = await lib.pipeline.runCapture({ tenantId, kind: "text", text: "Unpaid leave minus three hundred", appId });
      assert.equal(capture.collectionId, spending);
      // The amount is dropped, not stored as −300; the number check then holds it, as an entry whose said amount went missing.
      assert.equal(capture.status, "needs_confirmation");
      assert.deepEqual(capture.entries, [{ item: "unpaid leave", amount: null, date: null }]);
      const rows = await lib.db.select().from(lib.t.records).where(lib.eq(lib.t.records.collectionId, spending));
      assert.equal(rows.filter((r) => r.data.item === "unpaid leave").length, 0);
      assert.ok(rows.every((r) => r.data.amount !== -300));
      // Confirming it with the minus back is speech's too.
      const confirmed = await lib.pipeline.confirmCapture(tenantId, capture.id, [{ item: "unpaid leave", amount: -300 }], spending);
      assert.deepEqual(confirmed, { ok: false, errors: ["/amount must be >= 0"] });
      assert.ok(!(await lib.db.select().from(lib.t.records).where(lib.eq(lib.t.records.collectionId, spending))).some((r) => r.data.amount === -300));
    } finally {
      models.extract = extract;
    }
  });

  test("a voice rename keeps a −200", async () => {
    const before = await record(negative);
    const res = await lib.agent.updateRecord(tenantId, negative, { item: "Leave without pay" });
    assert.deepEqual(res?.data, { item: "Leave without pay", amount: -200, date: "2026-11-02" });
    assert.deepEqual((await record(negative)).data, { item: "Leave without pay", amount: -200, date: "2026-11-02" });
    assert.ok((await record(negative)).updatedAt >= before.updatedAt);
    // Speech still can't store a new negative: the value is dropped and the −200 stays.
    const neg = await lib.agent.updateRecord(tenantId, negative, { amount: -300 });
    assert.deepEqual(neg?.dropped, ["amount"]);
    assert.equal((await record(negative)).data.amount, -200);
  });
});
