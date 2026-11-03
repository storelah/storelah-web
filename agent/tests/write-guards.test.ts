/**
 * Who may write what, on Postgres (drizzle/0015_write_policy.sql, packages/shared/src/records/write-policy.ts): the actor
 * matrix against the guards, direct SQL refused whoever runs it, deleting an app or an account with a locked table in it,
 * what the record functions, the MCP tools and the voice agent say or do on a locked table or an app row, and an older
 * build's column calls.
 *
 * Needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts).
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Tx } from "@/lib/db/client";
import { APP_ROW_MCP_REASON, APP_ROW_REASON, COLUMNS_LOCKED_REASON, decide, LOCKED_TABLE_REASON, originOf, type WriteActor, type WriteOp } from "@storelah/shared/records/write-policy";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

async function load() {
  const [client, t, drizzle, create, change, trash, schemaEdit, limits, apps, account, mcp, agent] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/record-create"),
    import("@/lib/record-change"),
    import("@/lib/record-trash"),
    import("@/lib/schema-edit"),
    import("@/lib/record-limits"),
    import("@/lib/apps"),
    import("@/lib/account-delete"),
    import("@/lib/mcp/write-tools"),
    import("../db/write"),
  ]);
  return { ...client, t, ...drizzle, ...create, ...change, ...trash, ...schemaEdit, ...limits, ...apps, ...account, ...mcp, agent };
}
type Lib = Awaited<ReturnType<typeof load>>;
type Values = Record<string, unknown>;

/** The constraint a refusal names, through drizzle's wrapping, or null when it wasn't one. */
function constraintOf(e: unknown): string | null {
  for (let cur: unknown = e, depth = 0; cur && typeof cur === "object" && depth < 5; cur = (cur as { cause?: unknown }).cause, depth++) {
    const c = (cur as { constraint?: unknown }).constraint;
    if (typeof c === "string") return c;
  }
  return null;
}

class RolledBack extends Error {}

const ACTORS: WriteActor[] = ["speech", "person", "claude", "app"];
const PASS = "passes";
const LOCKED = "records_locked_table";
const APP_ROW = "records_app_row";
const SOURCE = "records_source_fixed";
const SIGNED = "records_signed_value";

describe("the write guards", { skip }, () => {
  let lib: Lib;
  let tenantId: string;
  let slug: string;
  /** An open table with a date field and a signed field. */
  let open: string;
  let other: string;
  let locked: string;
  let typed: string;
  let appRow: string;
  let lockedRow: string;
  let lockedAppRow: string;
  let negative: string;

  const asActor = <T,>(actor: WriteActor | undefined, fn: (tx: Tx) => Promise<T>) => lib.withTenant(tenantId, fn, actor ? { actor } : {});

  /** What the guards say to this write, which is rolled back either way, so rows stay as they are for the next one. */
  async function attempt(actor: WriteActor | undefined, write: (tx: Tx) => Promise<unknown>): Promise<string> {
    try {
      await asActor(actor, async (tx) => {
        await write(tx);
        throw new RolledBack();
      });
    } catch (e) {
      if (e instanceof RolledBack) return PASS;
      const constraint = constraintOf(e);
      if (constraint) return constraint;
      throw e;
    }
    throw new Error("the transaction should have rolled back");
  }

  const insert = (collectionId: string, data: Values, source = "form") => (tx: Tx) => tx.insert(lib.t.records).values({ tenantId, collectionId, data, source });
  const update = (id: string, data: Values) => (tx: Tx) => tx.update(lib.t.records).set({ data }).where(lib.eq(lib.t.records.id, id));
  const remove = (id: string) => (tx: Tx) => tx.delete(lib.t.records).where(lib.eq(lib.t.records.id, id));
  const rowsIn = async (collectionId: string) => (await lib.db.select({ id: lib.t.records.id }).from(lib.t.records).where(lib.eq(lib.t.records.collectionId, collectionId))).length;

  before(async () => {
    lib = await load();
    const { db, withTenant, t } = lib;
    const [tenant] = await db.insert(t.tenants).values({ name: "write guards test" }).returning({ id: t.tenants.id });
    tenantId = tenant.id;
    slug = `guards-${tenantId.slice(0, 8)}`;
    await withTenant(
      tenantId,
      async (tx) => {
        const [app] = await tx.insert(t.apps).values({ tenantId, slug, name: "Guards", prompt: "guards" }).returning({ id: t.apps.id });
        const tables = await tx
          .insert(t.collections)
          .values([
            { tenantId, appId: app.id, key: "income", label: "Money in", dateFieldKey: "date", signedFieldKey: "amount" },
            { tenantId, appId: app.id, key: "notes", label: "Notes" },
            { tenantId, appId: app.id, key: "plan", label: "Plan", writePolicy: "locked", schemaLocked: true },
          ])
          .returning({ id: t.collections.id, key: t.collections.key });
        [open, other, locked] = ["income", "notes", "plan"].map((key) => tables.find((c) => c.key === key)!.id);
        await tx.insert(t.fields).values([
          { tenantId, collectionId: open, key: "source", label: "Source", description: "Source", type: "text", position: 0 },
          { tenantId, collectionId: open, key: "amount", label: "Amount", description: "Amount", type: "currency", position: 1 },
          { tenantId, collectionId: open, key: "date", label: "Date", description: "Date", type: "date", position: 2 },
          { tenantId, collectionId: other, key: "source", label: "Source", description: "Source", type: "text", position: 0 },
          { tenantId, collectionId: locked, key: "keep", label: "Keep", description: "Keep", type: "number", position: 0 },
          { tenantId, collectionId: locked, key: "note", label: "Note", description: "Note", type: "text", position: 1 },
        ]);
        const rows = await tx
          .insert(t.records)
          .values([
            { tenantId, collectionId: open, data: { source: "Bonus", amount: 50, date: "2026-11-01" }, source: "form" },
            { tenantId, collectionId: open, data: { source: "Salary", amount: 3300, date: "2026-11-25" }, source: "app" },
            { tenantId, collectionId: locked, data: { keep: 20 }, source: "form" },
            { tenantId, collectionId: locked, data: { keep: 30 }, source: "app" },
            { tenantId, collectionId: open, data: { source: "Unpaid leave", amount: -200, date: "2026-11-02" }, source: "form" },
          ])
          .returning({ id: t.records.id });
        [typed, appRow, lockedRow, lockedAppRow, negative] = rows.map((r) => r.id);
      },
      { actor: "app" },
    );
  });

  after(async () => {
    if (!lib) return;
    if (tenantId) await lib.db.delete(lib.t.tenants).where(lib.eq(lib.t.tenants.id, tenantId));
    await lib.db.$client.end();
  });

  describe("the actor matrix", () => {
    const typedData = { source: "Bonus", amount: 60, date: "2026-11-01" };
    const typedDate = { source: "Bonus", amount: 50, date: "2026-11-09" };
    const appData = { source: "Salary", amount: 3400, date: "2026-11-25" };
    const appDate = { source: "Salary", amount: 3300, date: "2026-11-20" };
    const human = (a: WriteActor) => a !== "app";

    for (const actor of ACTORS) {
      test(`${actor} on an open table's typed row: the guard leaves it alone`, async () => {
        assert.equal(await attempt(actor, insert(open, typedData)), PASS);
        assert.equal(await attempt(actor, update(typed, typedData)), PASS);
        assert.equal(await attempt(actor, update(typed, typedDate)), PASS);
        assert.equal(await attempt(actor, remove(typed)), PASS);
      });

      test(`${actor} on an open table's app row`, async () => {
        assert.equal(await attempt(actor, insert(open, appData, "app")), human(actor) ? SOURCE : PASS);
        assert.equal(await attempt(actor, update(appRow, appData)), APP_ROW);
        assert.equal(await attempt(actor, update(appRow, appDate)), human(actor) ? APP_ROW : PASS);
        assert.equal(await attempt(actor, remove(appRow)), APP_ROW);
      });

      test(`${actor} on a locked table`, async () => {
        const expected = human(actor) ? LOCKED : PASS;
        assert.equal(await attempt(actor, insert(locked, { keep: 40 })), expected);
        for (const id of [lockedRow, lockedAppRow]) {
          assert.equal(await attempt(actor, update(id, { keep: 41 })), expected);
          assert.equal(await attempt(actor, remove(id)), expected);
        }
      });
    }

    test("whatever decide lets through, the guard lets through as well", async () => {
      const ops: Record<WriteOp, (row: string, table: string, source: string) => (tx: Tx) => Promise<unknown>> = {
        insert: (_row, table, source) => insert(table, table === locked ? { keep: 1 } : typedData, source),
        edit: (row, table) => update(row, table === locked ? { keep: 1 } : typedData),
        delete: (row) => remove(row),
        moveTable: (row, table, source) => async (tx) => {
          await remove(row)(tx);
          await insert(table === locked ? locked : other, table === locked ? { keep: 1 } : { source: "Moved" }, source)(tx);
        },
        moveDate: (row, table) => update(row, table === locked ? { keep: 1 } : row === appRow ? appDate : typedDate),
      };
      const cells = [
        { policy: "open", row: typed, table: open, source: "form" },
        { policy: "open", row: appRow, table: open, source: "app" },
        { policy: "locked", row: lockedRow, table: locked, source: "form" },
        { policy: "locked", row: lockedAppRow, table: locked, source: "app" },
      ] as const;
      for (const { policy, row, table, source } of cells) {
        for (const actor of ACTORS) {
          for (const op of Object.keys(ops) as WriteOp[]) {
            if (!decide({ policy, origin: originOf(source), actor, op }).ok) continue;
            // A person or Claude asks for moveStart. The command writes it as the app.
            const writer = op === "moveDate" ? "app" : actor;
            assert.equal(await attempt(writer, ops[op](row, table, source)), PASS, `${actor} ${op} ${policy} ${source}`);
          }
        }
      }
    });

    test("no actor counts as speech, and an actor ends with its transaction", async () => {
      assert.equal(await attempt(undefined, update(appRow, appDate)), APP_ROW);
      assert.equal(await attempt(undefined, insert(locked, { keep: 40 })), LOCKED);
      assert.equal(await attempt(undefined, insert(open, { source: "Refund", amount: -5 })), SIGNED);
      // One connection at a time would reuse the app's; the setting must be gone from it either way.
      for (let i = 0; i < 12; i++) {
        assert.equal(await attempt("app", update(appRow, appDate)), PASS);
        assert.equal(await attempt(undefined, update(appRow, appDate)), APP_ROW);
      }
    });

    test("a row's source can't change, not even for the app", async () => {
      for (const actor of ACTORS) {
        const change = (id: string, source: string) => (tx: Tx) => tx.update(lib.t.records).set({ source }).where(lib.eq(lib.t.records.id, id));
        assert.equal(await attempt(actor, change(typed, "app")), SOURCE);
        assert.equal(await attempt(actor, change(appRow, "form")), SOURCE);
      }
    });

    test("a row can't leave a locked table by changing table, and an app row stays in its own", async () => {
      const moved = (id: string, collectionId: string) => (tx: Tx) => tx.update(lib.t.records).set({ collectionId }).where(lib.eq(lib.t.records.id, id));
      assert.equal(await attempt("person", moved(lockedRow, other)), LOCKED);
      assert.equal(await attempt("person", moved(typed, locked)), LOCKED);
      assert.equal(await attempt("app", moved(appRow, other)), APP_ROW);
    });

    test("speech stores no negative in the signed field, and can edit the rest of a row that holds one", async () => {
      const row = { source: "Unpaid leave", amount: -200, date: "2026-11-02" };
      assert.equal(await attempt("speech", insert(open, { source: "Refund", amount: -5 })), SIGNED);
      assert.equal(await attempt("speech", update(typed, { source: "Bonus", amount: -1 })), SIGNED);
      assert.equal(await attempt("speech", update(negative, { ...row, amount: -300 })), SIGNED);
      assert.equal(await attempt("speech", update(negative, { ...row, source: "Leave" })), PASS);
      assert.equal(await attempt("speech", remove(negative)), PASS);
      assert.equal(await attempt("speech", insert(other, { source: "Refund", amount: -5 })), PASS, "only the signed field counts");
      assert.equal(await attempt("speech", insert(open, { source: "Refund", amount: "-5" })), PASS, "a string isn't a negative amount, and the validator stops it first");
      for (const actor of ["person", "claude", "app"] as const) assert.equal(await attempt(actor, insert(open, { source: "Refund", amount: -5 })), PASS);
    });
  });

  describe("direct SQL", () => {
    test("is refused for the owner connection too, which skips RLS but not the guards", async () => {
      const { db, sql } = lib;
      const refusal = async (statement: ReturnType<typeof sql>) => {
        try {
          await db.execute(statement);
          return PASS;
        } catch (e) {
          return constraintOf(e);
        }
      };
      assert.equal(await refusal(sql`update records set data = data || '{"keep": 99}'::jsonb where id = ${lockedRow}::uuid`), LOCKED);
      assert.equal(await refusal(sql`delete from records where id = ${lockedRow}::uuid`), LOCKED);
      assert.equal(await refusal(sql`insert into records (tenant_id, collection_id, data, source) values (${tenantId}::uuid, ${locked}::uuid, '{}'::jsonb, 'form')`), LOCKED);
      assert.equal(await refusal(sql`delete from records where id = ${appRow}::uuid`), APP_ROW);
      assert.equal(await refusal(sql`update records set data = '{}'::jsonb where id = ${appRow}::uuid`), APP_ROW);
      assert.equal(await refusal(sql`insert into records (tenant_id, collection_id, data, source) values (${tenantId}::uuid, ${open}::uuid, '{}'::jsonb, 'app')`), SOURCE);
      assert.equal(await refusal(sql`insert into fields (tenant_id, collection_id, key, label, description, type) values (${tenantId}::uuid, ${locked}::uuid, 'more', 'More', 'More', 'text')`), "fields_schema_locked");
      assert.equal(await refusal(sql`delete from fields where collection_id = ${locked}::uuid`), "fields_schema_locked");
    });

    test("a refusal reads in words, never the database's", async () => {
      const said = async (write: () => Promise<unknown>) => {
        try {
          await write();
        } catch (e) {
          return lib.limitErrorMessage(e);
        }
        return "no refusal";
      };
      assert.equal(await said(() => asActor("person", (tx) => tx.delete(lib.t.records).where(lib.eq(lib.t.records.id, lockedRow)))), LOCKED_TABLE_REASON);
      assert.equal(await said(() => asActor("person", (tx) => tx.delete(lib.t.records).where(lib.eq(lib.t.records.id, appRow)))), APP_ROW_REASON);
      assert.equal(await said(() => asActor("person", (tx) => tx.delete(lib.t.fields).where(lib.eq(lib.t.fields.collectionId, locked)))), COLUMNS_LOCKED_REASON);
    });
  });

  describe("columns", () => {
    const fieldRows = () => lib.db.select().from(lib.t.fields).where(lib.eq(lib.t.fields.collectionId, locked)).orderBy(lib.t.fields.position);
    const noModel = async () => {
      throw new Error("no model call on a locked table");
    };

    test("an older build's column calls are refused in words, before any model call, and change nothing", async () => {
      const before = await fieldRows();
      const refused = { ok: false, error: COLUMNS_LOCKED_REASON };
      assert.deepEqual(await lib.addField(tenantId, locked, { label: "More", type: "text" }, noModel), refused);
      assert.deepEqual(await lib.addField(tenantId, locked, { label: "More", type: "text", description: "Its own words" }, noModel), refused);
      assert.deepEqual(await lib.updateFieldContext(tenantId, locked, before[0].id, "", noModel), refused);
      assert.deepEqual(await lib.updateFieldContext(tenantId, locked, before[0].id, "New words"), refused);
      assert.deepEqual(await lib.removeField(tenantId, locked, before[1].id), refused);
      assert.deepEqual(await fieldRows(), before);
    });

    test("an open table's columns change as before, and the app can write a locked table's", async () => {
      const added = await lib.addField(tenantId, other, { label: "Extra", type: "text", description: "Extra" });
      assert.ok(added.ok);
      assert.ok((await lib.updateFieldContext(tenantId, other, added.field.id, "More words")).ok);
      assert.ok((await lib.removeField(tenantId, other, added.field.id)).ok);

      const asApp = (write: (tx: Tx) => Promise<unknown>) => attempt("app", write);
      const [first] = await fieldRows();
      assert.equal(await asApp((tx) => tx.insert(lib.t.fields).values({ tenantId, collectionId: locked, key: "more", label: "More", description: "More", type: "text" })), PASS);
      assert.equal(await asApp((tx) => tx.update(lib.t.fields).set({ description: "Setup" }).where(lib.eq(lib.t.fields.id, first.id))), PASS);
      assert.equal(await asApp((tx) => tx.delete(lib.t.fields).where(lib.eq(lib.t.fields.id, first.id))), PASS);
    });

    test("the wire says how a table is written", async () => {
      const body = await lib.appBundleResponse(tenantId, slug);
      const byKey = new Map(body!.collections.map((c) => [c.key, c]));
      assert.deepEqual([byKey.get("income")!.writePolicy, byKey.get("income")!.schemaLocked, byKey.get("income")!.signedFieldKey], ["open", false, "amount"]);
      assert.deepEqual([byKey.get("plan")!.writePolicy, byKey.get("plan")!.schemaLocked, byKey.get("plan")!.signedFieldKey], ["locked", true, null]);
      const listed = (await lib.appsResponse(tenantId)).apps.find((a) => a.slug === slug);
      assert.equal(listed!.collections.find((c) => c.key === "plan")!.writePolicy, "locked");
    });
  });

  describe("the record functions", () => {
    test("a person is refused a locked table in words", async () => {
      assert.deepEqual(await lib.createRecord(tenantId, locked, { keep: 5 }, "form", "person"), { ok: false, errors: [LOCKED_TABLE_REASON] });
      assert.deepEqual(await lib.changeRecord(tenantId, lockedRow, { keep: 5 }, "person"), { ok: false, errors: [LOCKED_TABLE_REASON] });
      const count = await rowsIn(locked);
      assert.deepEqual(await lib.trashRecords(tenantId, locked, [lockedRow], "person"), { error: LOCKED_TABLE_REASON });
      assert.equal(await rowsIn(locked), count);
    });

    test("nobody but the app edits or deletes an app row, and a batch with one in it stays whole", async () => {
      for (const actor of ["person", "claude", "speech"] as const) {
        assert.deepEqual(await lib.changeRecord(tenantId, appRow, { amount: 1 }, actor), { ok: false, errors: [APP_ROW_REASON] });
        assert.deepEqual(await lib.trashRecords(tenantId, open, [appRow], actor), { error: APP_ROW_REASON });
      }
      const count = await rowsIn(open);
      assert.deepEqual(await lib.trashRecords(tenantId, open, [typed, appRow], "person"), { error: APP_ROW_REASON });
      assert.equal(await rowsIn(open), count, "the typed row in the batch stays too");
    });

    test("a typed row is still everyone's to change, and to bring back", async () => {
      const made = await lib.createRecord(tenantId, open, { source: "Refund", amount: 12, date: "2026-11-03" }, "form", "person");
      assert.ok(made?.ok);
      assert.deepEqual(await lib.changeRecord(tenantId, made.id, { amount: 13 }, "claude"), { ok: true, id: made.id });
      const gone = await lib.trashRecords(tenantId, open, [made.id], "speech");
      assert.ok(gone && "batchId" in gone);
      assert.equal(await lib.restoreRecords(tenantId, gone.batchId, "person"), 1);
      const again = await lib.trashRecords(tenantId, open, [made.id], "person");
      assert.ok(again && "batchId" in again);
    });

    test("a locked table's trash stays in the trash for anyone but a command", async () => {
      const { db, t, eq } = lib;
      const batchId = randomUUID();
      const id = randomUUID();
      const now = new Date();
      await db.insert(t.deletedRecords).values({ id, tenantId, collectionId: locked, seq: 90, data: { keep: 7 }, source: "form", createdAt: now, updatedAt: now, batchId });
      assert.deepEqual(await lib.restoreRecords(tenantId, batchId, "person"), { error: LOCKED_TABLE_REASON });
      assert.equal((await db.select().from(t.deletedRecords).where(eq(t.deletedRecords.batchId, batchId))).length, 1, "the batch stays");
      assert.equal(await lib.restoreRecords(tenantId, batchId, "app"), 1);
      await asActor("app", (tx) => tx.delete(t.records).where(eq(t.records.id, id)));
    });

    test("the MCP tools write as claude and say why not", async () => {
      const caller = { tenantId, userId: "u1", clientId: "c1", scopes: ["data:write"] };
      const tool = (name: string) => lib.WRITE_TOOLS.find((x) => x.name === name)!;
      const said = async (name: string, input: unknown) => {
        try {
          await tool(name).run(caller, input as never);
        } catch (e) {
          return (e as Error).message;
        }
        return "no refusal";
      };
      assert.equal(await said("add_entry", { app: slug, table: "plan", values: { keep: 5 } }), LOCKED_TABLE_REASON);
      assert.equal(await said("update_entry", { id: lockedRow, values: { keep: 5 } }), LOCKED_TABLE_REASON);
      assert.equal(await said("delete_entry", { id: lockedRow }), LOCKED_TABLE_REASON);
      // To Claude, the way forward is the tool that makes the change.
      assert.equal(await said("update_entry", { id: appRow, values: { amount: 1 } }), APP_ROW_MCP_REASON);
      assert.equal(await said("delete_entry", { id: appRow }), APP_ROW_MCP_REASON);
    });

    test("the voice agent writes as speech, and is refused a locked table and an app row in words", async () => {
      const fields = await lib.db.select().from(lib.t.fields).where(lib.eq(lib.t.fields.collectionId, locked));
      const table = { collectionId: locked, collectionKey: "plan", label: "Plan", fields, app: { id: "a", name: "Guards" } } as unknown as Parameters<typeof lib.agent.writeRecord>[0]["table"];
      const inWords = (reason: string) => (e: unknown) => e instanceof lib.WriteRefusedError && e.message === reason && constraintOf(e) === null;
      await assert.rejects(
        lib.agent.writeRecord({ tenantId, sessionId: randomUUID(), turnId: randomUUID(), table, data: { keep: 5 }, source: "voice", transcript: "keep five", routeInfo: {}, confidence: 1, timings: {} }),
        inWords(LOCKED_TABLE_REASON),
      );
      await assert.rejects(lib.agent.updateRecord(tenantId, appRow, { source: "Renamed" }), inWords(APP_ROW_REASON));
      await assert.rejects(lib.agent.moveRecord(tenantId, typed, locked, table), inWords(LOCKED_TABLE_REASON));
      assert.equal(await lib.agent.undoRecord(tenantId, appRow), null, "nothing to undo: it stays");
      assert.ok((await lib.db.select().from(lib.t.records).where(lib.eq(lib.t.records.id, appRow))).length === 1);
    });
  });

  describe("deleting everything", () => {
    /** A workspace with a locked table that has fields, an app row and a trashed row. */
    async function workspace(name: string) {
      const { db, withTenant, t } = lib;
      const [tenant] = await db.insert(t.tenants).values({ name }).returning({ id: t.tenants.id });
      const id = tenant.id;
      const appSlug = `${name}-${id.slice(0, 8)}`;
      await withTenant(
        id,
        async (tx) => {
          const [app] = await tx.insert(t.apps).values({ tenantId: id, slug: appSlug, name, prompt: name }).returning({ id: t.apps.id });
          const [lockedTable, openTable] = await tx
            .insert(t.collections)
            .values([
              { tenantId: id, appId: app.id, key: "plan", label: "Plan", writePolicy: "locked", schemaLocked: true },
              { tenantId: id, appId: app.id, key: "income", label: "Money in", schemaLocked: true },
            ])
            .returning({ id: t.collections.id });
          await tx.insert(t.fields).values([
            { tenantId: id, collectionId: lockedTable.id, key: "keep", label: "Keep", description: "Keep", type: "number" },
            { tenantId: id, collectionId: openTable.id, key: "amount", label: "Amount", description: "Amount", type: "currency" },
          ]);
          await tx.insert(t.records).values([
            { tenantId: id, collectionId: lockedTable.id, data: { keep: 20 }, source: "form" },
            { tenantId: id, collectionId: lockedTable.id, data: { keep: 30 }, source: "app" },
            { tenantId: id, collectionId: openTable.id, data: { amount: 3300 }, source: "app" },
          ]);
          const now = new Date();
          await tx.insert(t.deletedRecords).values({ id: randomUUID(), tenantId: id, collectionId: lockedTable.id, seq: 9, data: { keep: 1 }, source: "form", createdAt: now, updatedAt: now, batchId: randomUUID() });
        },
        { actor: "app" },
      );
      return { id, appSlug };
    }
    const held = async (id: string) => {
      const { db, t, eq } = lib;
      const counts = await Promise.all([t.apps, t.collections, t.fields, t.records, t.deletedRecords].map(async (table) => (await db.select({ id: table.id }).from(table).where(eq(table.tenantId, id))).length));
      return counts;
    };

    test("deleting an app takes a locked table with fields and every row, for a person", async () => {
      const { id, appSlug } = await workspace("delete-app");
      assert.deepEqual(await held(id), [1, 2, 2, 3, 1]);
      assert.equal(await lib.deleteApp(id, appSlug, { deleteObjects: async () => 0 }), true);
      assert.deepEqual(await held(id), [0, 0, 0, 0, 0]);
      await lib.db.delete(lib.t.tenants).where(lib.eq(lib.t.tenants.id, id));
    });

    test("deleting an account does too", async () => {
      const { db, t, eq } = lib;
      const { id } = await workspace("delete-account");
      const userId = `test-guards-${randomUUID()}`;
      await db.insert(t.authUsers).values({ id: userId, name: "G", email: `${userId}@test.invalid`, tenantId: id });
      await lib.deleteAccountData(userId, id, { deleteObjectsByPrefix: async () => 0 });
      assert.deepEqual(await held(id), [0, 0, 0, 0, 0]);
      assert.equal((await db.select().from(t.tenants).where(eq(t.tenants.id, id))).length, 0);
      await db.delete(t.authUsers).where(eq(t.authUsers.id, userId));
    });
  });
});
