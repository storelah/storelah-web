/**
 * Claude on a money app over MCP (src/lib/mcp/write-tools.ts, src/lib/money/claude.ts), through a real MCP client: the
 * locked tables' rows written as commands within the app's rules, a From off a pay-month start refused, the app's rows
 * refused with the way forward but a payday row's new date moving its start, change_numbers, describe_app marking the
 * locked tables, a notice for each change on an app with the engine and none on one without, and log_entry never
 * reaching a locked table.
 *
 * The capture's model calls are stood in for (pipeline.ts captureModels): no network. Needs a migrated throwaway
 * Postgres (TEST_DATABASE_URL, see tenant-isolation.test.ts), and is skipped without one.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { moveBounds } from "@storelah/shared/money/commands";
import { APP_ROW_MCP_REASON } from "@storelah/shared/records/write-policy";
import type { EngineApp } from "./fixtures/engine-app";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
process.env.DATABASE_URL = url ?? process.env.DATABASE_URL ?? "postgres://unused@127.0.0.1:1/unused";
process.env.DASHSCOPE_API_KEY ??= "test-key-unused";
process.env.CAPTURE_LOG = "off";

async function load() {
  const [server, client, t, drizzle, store, fixture, pipeline, cache, format] = await Promise.all([
    import("@/lib/mcp/server"),
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/money/store"),
    import("./fixtures/engine-app"),
    import("@/lib/ai/pipeline"),
    import("@/lib/ingest/schema-cache"),
    import("@storelah/shared/format"),
  ]);
  return { ...server, ...client, t, ...drizzle, ...store, ...fixture, pipeline, cache, ...format };
}
type Lib = Awaited<ReturnType<typeof load>>;
type Res = { isError?: boolean; structuredContent?: Record<string, unknown>; content: { type: string; text?: string }[] };

describe("Claude on a money app", { skip }, () => {
  let lib: Lib;
  let tenantId: string;
  let userId: string;
  let app: EngineApp;
  let plain: { slug: string; collectionId: string };
  let call: (name: string, args: Record<string, unknown>) => Promise<Res>;
  let close: () => Promise<void>;
  let offered: string[][] = [];

  const data = (r: Res) => {
    assert.ok(!r.isError, r.content.map((c) => c.text).join(" "));
    return r.structuredContent as never;
  };
  const errorText = (r: Res) => {
    assert.ok(r.isError, `expected a tool error, got ${JSON.stringify(r.structuredContent)}`);
    return r.content.map((c) => c.text).join(" ");
  };
  const facts = async () => (await lib.loadMoney(tenantId, app.slug))!;
  const noticesOf = async (appId: string) =>
    (await lib.db.select().from(lib.t.notices).where(lib.eq(lib.t.notices.appId, appId)).orderBy(lib.asc(lib.t.notices.createdAt))).map((n) => [n.kind, n.payload, n.actor]);
  const rowsIn = async (collectionId: string) => (await lib.db.select().from(lib.t.records).where(lib.eq(lib.t.records.collectionId, collectionId))).length;

  before(async () => {
    lib = await load();
    const [tenant] = await lib.db.insert(lib.t.tenants).values({ name: "mcp numbers test" }).returning({ id: lib.t.tenants.id });
    tenantId = tenant.id;
    userId = `mcp-numbers-${randomUUID()}`;
    await lib.db.insert(lib.t.authUsers).values({ id: userId, name: "Aina", email: `${userId}@test.invalid`, tenantId });
    app = await lib.makeEngineApp(tenantId, lib.localToday());
    // An app with a config but no engine, as Gym and To-do have one for their layout.
    plain = await lib.withTenant(tenantId, async (tx) => {
      const [made] = await tx.insert(lib.t.apps).values({ tenantId, slug: `gym-${randomUUID().slice(0, 8)}`, name: "Gym", prompt: "", config: { layout: { fixed: true } } }).returning({ id: lib.t.apps.id, slug: lib.t.apps.slug });
      const [col] = await tx.insert(lib.t.collections).values({ tenantId, appId: made.id, key: "sessions", label: "Sessions", dateFieldKey: "date" }).returning({ id: lib.t.collections.id });
      await tx.insert(lib.t.fields).values([
        { tenantId, collectionId: col.id, key: "what", label: "What", description: "The workout", type: "text", position: 0 },
        { tenantId, collectionId: col.id, key: "date", label: "Date", description: "The day", type: "date", position: 1 },
      ]);
      return { slug: made.slug, collectionId: col.id };
    });
    lib.cache.invalidateTenantSchema(tenantId);

    const server = lib.createMcpServer({ tenantId, userId, clientId: "test-client", scopes: ["data:read", "data:write"] });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: "test", version: "1" });
    await client.connect(clientSide);
    call = async (name, args) => (await client.callTool({ name, arguments: args })) as Res;
    close = () => client.close();

    const models = lib.pipeline.captureModels;
    models.decide = async (_transcript, apps) => {
      const tables = apps.flatMap((a) => a.tables);
      offered.push(tables.map((x) => x.col.id));
      // Sure of Commitments if it were offered, as a sentence that names rent would be; else of Spending.
      const winner = tables.find((x) => x.col.id === app.tables.commitments) ?? tables.find((x) => x.col.id === app.tables.spending);
      const probabilities = Object.fromEntries([...tables.map((x) => [x.key, x === winner ? 0.97 : 0.01] as const), ["none_of_these", 0.01]]);
      return { answers: { route: { choice: winner?.key ?? "none_of_these", probabilities, confidence: 0.97 } }, model: "stub", ms: 1 };
    };
    models.extract = async () => ({ entries: [{ item: "rent", amount: 800 }], ms: 1, attempts: 1 });
    models.fieldContexts = async () => assert.fail("every field has a context");
  });

  after(async () => {
    if (!lib) return;
    await close?.();
    await lib.db.delete(lib.t.authUsers).where(lib.eq(lib.t.authUsers.id, userId));
    await lib.db.delete(lib.t.tenants).where(lib.eq(lib.t.tenants.id, tenantId));
    await lib.pool.end();
  });

  test("describe_app marks the locked tables and says how to change them; an app without them says nothing", async () => {
    const d = data(await call("describe_app", { app: app.slug })) as { tables: { key: string; locked?: boolean }[]; numbers?: string };
    assert.deepEqual(d.tables.filter((x) => x.locked).map((x) => x.key).sort(), ["commitments", "plan"]);
    assert.match(d.numbers ?? "", /change_numbers/);
    const g = data(await call("describe_app", { app: plain.slug })) as { tables: { locked?: boolean }[]; numbers?: string };
    assert.equal(g.numbers, undefined);
    assert.ok(g.tables.every((x) => !x.locked));
  });

  test("a locked table's rows are added, fixed and deleted as commands, within the app's rules", async () => {
    const start = (await facts()).sources[0].nextNatural!;
    const before = await noticesOf(app.appId);
    const added = data(await call("add_entry", { app: app.slug, table: "commitments", values: { what: "Phone", amount: 50, day: "20", from: start } })) as { changed: boolean; command: string };
    assert.deepEqual([added.changed, added.command], [true, "changeCommitments"]);
    const phone = (await facts()).commitments.find((c) => c.what === "Phone");
    assert.deepEqual([phone?.amount, phone?.day, phone?.from], [5000, 20, start]);

    const fixed = data(await call("update_entry", { id: app.rentId, values: { amount: 800 } })) as { changed: boolean; command: string };
    assert.deepEqual([fixed.changed, fixed.command], [true, "fixCommitment"]);
    assert.equal((await facts()).commitments.find((c) => c.id === app.rentId)?.amount, 80_000);

    const kept = data(await call("add_entry", { app: app.slug, table: "plan", values: { from: start, save: 300 } })) as { changed: boolean };
    assert.equal(kept.changed, true);
    assert.ok((await facts()).plan.some((p) => p.from === start && p.save === 30_000));

    const gone = data(await call("delete_entry", { id: phone!.id })) as { changed: boolean; command: string };
    assert.deepEqual([gone.changed, gone.command], [true, "deleteRow"]);
    assert.ok(!(await facts()).commitments.some((c) => c.what === "Phone"));
    // The first Plan row stays, in the app's own words.
    assert.match(errorText(await call("delete_entry", { id: app.planId })), /\w/);
    assert.ok((await facts()).plan.some((p) => p.id === app.planId));

    // Each change posted its notice, as Claude.
    const after = (await noticesOf(app.appId)).slice(before.length);
    assert.equal(after.length, 4);
    assert.ok(after.every(([kind, , actor]) => kind === "claude_changed" && actor === "claude"));
  });

  test("a From off a pay-month start, or a backdated Plan, is refused and writes nothing", async () => {
    const start = (await facts()).sources[0].nextNatural!;
    const off = `${start.slice(0, 8)}20`;
    const before = await rowsIn(app.tables.commitments);
    const said = errorText(await call("add_entry", { app: app.slug, table: "commitments", values: { what: "Gym", amount: 120, day: "5", from: off } }));
    assert.ok(said.length > 0 && !/at least one/.test(said), said);
    assert.equal(await rowsIn(app.tables.commitments), before);
    const backdated = app.salaryRows[1].natural;
    assert.ok(errorText(await call("add_entry", { app: app.slug, table: "plan", values: { from: backdated, save: 400 } })).length > 0);
    assert.match(errorText(await call("add_entry", { app: app.slug, table: "plan", values: { save: 400 } })), /from/);
  });

  test("a commitment's day is a whole day of the month 1 to 31 or last, or it's refused", async () => {
    const start = (await facts()).sources[0].nextNatural!;
    const before = await rowsIn(app.tables.commitments);
    for (const day of ["5th", 0, 32, 4.5, "first", "1.5"]) {
      const said = errorText(await call("add_entry", { app: app.slug, table: "commitments", values: { what: "Gym", amount: 120, day, from: start } }));
      assert.match(said, /a day of the month or "last"/, `day ${JSON.stringify(day)}`);
      assert.match(errorText(await call("update_entry", { id: app.rentId, values: { day } })), /a day of the month or "last"/, `fix day ${JSON.stringify(day)}`);
    }
    assert.equal(await rowsIn(app.tables.commitments), before);
    data(await call("add_entry", { app: app.slug, table: "commitments", values: { what: "Gym", amount: 120, day: "15 ", from: start } }));
    assert.equal((await facts()).commitments.find((c) => c.what === "Gym")?.day, 15);
    data(await call("update_entry", { id: app.rentId, values: { day: "last" } }));
    assert.equal((await facts()).commitments.find((c) => c.id === app.rentId)?.day, "last");
  });

  test("a row the app added is refused with the way forward; a payday row's new date moves its start", async () => {
    const row = app.salaryRows[1];
    assert.equal(errorText(await call("update_entry", { id: row.id, values: { amount: 1 } })), APP_ROW_MCP_REASON);
    assert.equal(errorText(await call("update_entry", { id: row.id, values: { amount: 1, date: row.natural } })), APP_ROW_MCP_REASON);
    assert.equal(errorText(await call("delete_entry", { id: row.id })), APP_ROW_MCP_REASON);
    const day = moveBounds(await facts(), 1).first;
    assert.notEqual(day, row.natural);
    const moved = data(await call("update_entry", { id: row.id, values: { date: day } })) as { changed: boolean; command: string };
    assert.deepEqual([moved.changed, moved.command], [true, "moveStart"]);
    const f = await facts();
    assert.equal(f.moneyIn.find((r) => r.id === row.id)?.date, day);
    assert.equal(f.postings.find((p) => p.recordId === row.id)?.natural, row.natural);
  });

  test("change_numbers runs any command once, says when it was already so, and refuses what isn't one", async () => {
    const start = (await facts()).sources[0].nextNatural!;
    // Amounts in ringgit, as add_entry and update_entry take them.
    const command = { kind: "newAmount", sourceId: app.salaryId, from: start, amount: 3500 };
    assert.deepEqual(data(await call("change_numbers", { app: app.slug, command })), { changed: true, command: "newAmount" });
    assert.equal((await facts()).sources[0].steps.find((s) => s.from === start)?.amount, 350_000);
    const again = data(await call("change_numbers", { app: app.slug, command })) as { changed: boolean };
    assert.equal(again.changed, false);
    assert.match(errorText(await call("change_numbers", { app: app.slug, command: { kind: "dropTable" } })), /isn't a change/);
    assert.match(errorText(await call("change_numbers", { app: app.slug, command: { ...command, amount: 3500.505 } })), /isn't a change/);
    const rent = (await facts()).commitments.find((c) => c.id === app.rentId)!;
    const fix = { kind: "fixCommitment", id: rent.id, what: rent.what, amount: 750.5, day: rent.day, from: rent.from, until: rent.until };
    data(await call("change_numbers", { app: app.slug, command: fix }));
    assert.equal((await facts()).commitments.find((c) => c.id === app.rentId)?.amount, 75_050);
    assert.match(errorText(await call("change_numbers", { app: plain.slug, command })), /no numbers/);
  });

  test("an open table's change posts a notice on an app with the engine, and none on one without", async () => {
    const before = (await noticesOf(app.appId)).length;
    const spent = data(await call("add_entry", { app: app.slug, table: "expenses", values: { item: "Kopi", amount: 3, date: lib.localToday() } })) as { entry: { id: string } };
    await call("update_entry", { id: spent.entry.id, values: { amount: 4 } });
    // The same value again writes nothing, so it says nothing.
    await call("update_entry", { id: spent.entry.id, values: { amount: 4 } });
    await call("delete_entry", { id: spent.entry.id });
    assert.deepEqual((await noticesOf(app.appId)).slice(before), [
      ["claude_changed", { what: "Spending" }, "claude"],
      ["claude_changed", { what: "Spending" }, "claude"],
      ["claude_changed", { what: "Spending" }, "claude"],
    ]);
    data(await call("add_entry", { app: plain.slug, values: { what: "Squats", date: lib.localToday() } }));
    assert.deepEqual(await noticesOf((await lib.db.select({ id: lib.t.apps.id }).from(lib.t.apps).where(lib.eq(lib.t.apps.slug, plain.slug)))[0].id), []);
  });

  test("log_entry files as speech, so it is never offered a locked table and writes none", async () => {
    offered = [];
    const [commitments, plan] = [await rowsIn(app.tables.commitments), await rowsIn(app.tables.plan)];
    const r = data(await call("log_entry", { text: "rent 800 from next month" })) as { status: string; table: string | null };
    assert.ok(offered.length > 0, "the capture decided");
    assert.ok(offered.every((ids) => !ids.includes(app.tables.commitments) && !ids.includes(app.tables.plan)), "never offered a locked table");
    assert.notEqual(r.table, "commitments");
    assert.deepEqual([await rowsIn(app.tables.commitments), await rowsIn(app.tables.plan)], [commitments, plan]);
  });
});
