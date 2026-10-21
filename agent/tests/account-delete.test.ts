/**
 * Deleting an account (src/lib/account-delete.ts, run by Better Auth's deleteUser.beforeDelete): the workspace's
 * files are removed under `<tenantId>/` first, the AI usage log loses its payloads, and the workspace row goes with
 * every tenant table under it, while another person's workspace is untouched and the shared demo tenant is refused.
 * Also GET /api/me's body (src/lib/me.ts): not admitted without the pre-release code while the gate is on.
 *
 * The database part needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set (see
 * tenant-isolation.test.ts for how to start one). The bucket is a fake passed through the deps seam.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

describe("GET /api/me body", () => {
  const member = { signedIn: true as const, userId: "u1", name: "Ana", email: "ana@test.invalid", image: null, role: "user" as const };
  const usage = [{ quota: "build" as const, label: "Build", used: 2, limit: 10, resetsAt: new Date("2026-10-19T16:00:00.000Z") }];

  test("not admitted without prereleaseAt while the gate is on; admitted once the code is in or the gate is off", async () => {
    const { isAdmitted } = await import("@/lib/me");
    assert.equal(isAdmitted(null, true), false);
    assert.equal(isAdmitted(undefined, true), false);
    assert.equal(isAdmitted(new Date(), true), true);
    assert.equal(isAdmitted(null, false), true);
  });

  test("meBody: no usage before admission, ISO resetsAt after, readOnly while simulating", async () => {
    const { meBody, isAdmitted } = await import("@/lib/me");
    const out = meBody({ ...member, admitted: isAdmitted(null, true) }, { gate: true, usage });
    assert.equal(out.admitted, false);
    assert.equal(out.gate, true);
    assert.deepEqual(out.usage, []);
    assert.equal(out.readOnly, false);
    assert.deepEqual(out.user, { id: "u1", name: "Ana", email: "ana@test.invalid", image: null, role: "user" });

    const sim = { adminId: "admin", adminName: "Admin", expiresAt: new Date() };
    const inside = meBody({ ...member, admitted: true, simulation: sim }, { gate: true, usage });
    assert.equal(inside.readOnly, true);
    assert.deepEqual(inside.usage, [{ ...usage[0], resetsAt: "2026-10-19T16:00:00.000Z" }]);
  });
});

describe("deleteObjectsByPrefix", () => {
  test("refuses a prefix that could reach beyond one folder", async () => {
    const { deleteObjectsByPrefix } = await import("@/lib/storage/s3");
    for (const prefix of ["", "/", "tenant-a", "tenant-a/captures"]) await assert.rejects(deleteObjectsByPrefix(prefix), /refusing prefix/);
  });
});

type Lib = Awaited<ReturnType<typeof load>>;
async function load() {
  const [client, t, drizzle, mod, workspace] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/account-delete"),
    import("@/lib/db/workspace"),
  ]);
  return { ...client, t, ...drizzle, ...mod, DEMO_TENANT_ID: workspace.DEMO_TENANT_ID };
}

type Workspace = { tenantId: string; userId: string; usageId: number };

/** One person's workspace with an app, table, field, entry, deleted entry, view, capture, conversation, template and a logged AI call. */
async function workspace(lib: Lib, name: string): Promise<Workspace> {
  const { db, withTenant, t } = lib;
  const [tenant] = await db.insert(t.tenants).values({ name: `${name}'s workspace` }).returning({ id: t.tenants.id });
  const tenantId = tenant.id;
  const userId = `test-del-${name}-${randomUUID()}`;
  await db.insert(t.authUsers).values({ id: userId, name, email: `${userId}@test.invalid`, tenantId });
  await withTenant(tenantId, async (tx) => {
    const [app] = await tx.insert(t.apps).values({ tenantId, slug: `shop-${name}-${randomUUID().slice(0, 8)}`, name: `${name}'s shop`, prompt: "a shop" }).returning({ id: t.apps.id });
    const [col] = await tx.insert(t.collections).values({ tenantId, appId: app.id, key: "sales", label: "Sales" }).returning({ id: t.collections.id });
    await tx.insert(t.fields).values({ tenantId, collectionId: col.id, key: "item", label: "Item", description: "Item", type: "text" });
    await tx.insert(t.records).values({ tenantId, collectionId: col.id, data: { item: `${name}'s secret` } });
    const now = new Date();
    await tx.insert(t.deletedRecords).values({ id: randomUUID(), tenantId, collectionId: col.id, seq: 1, data: { item: "gone" }, source: "manual", createdAt: now, updatedAt: now, batchId: randomUUID() });
    await tx.insert(t.components).values({ tenantId, appId: app.id, type: "table", version: 1, config: {} });
    await tx.insert(t.captures).values({ tenantId, kind: "text", status: "needs_confirmation", transcript: `${name} sold a thing`, collectionId: col.id, entries: [{ item: "thing" }] });
    await tx.insert(t.conversations).values({ id: randomUUID(), tenantId, userId, title: `${name}'s chat`, messages: [] });
    await tx.insert(t.templates).values({ tenantId, slug: `tpl-${name}-${randomUUID().slice(0, 8)}`, authorName: name, name: `${name}'s template`, spec: {} });
  });
  const [usage] = await db
    .insert(t.aiUsageLog)
    .values({ requestId: randomUUID(), userId, tenantId, flow: "ingest", step: "extract", model: "qwen-test", status: "error", error: `${name}'s words`, payload: { said: `${name}'s words` } })
    .returning({ id: t.aiUsageLog.id });
  return { tenantId, userId, usageId: usage.id };
}

describe("deleteAccountData", { skip }, () => {
  let lib: Lib;
  let a: Workspace;
  let b: Workspace;
  const usageIds: number[] = [];

  before(async () => {
    lib = await load();
    a = await workspace(lib, "a");
    b = await workspace(lib, "b");
    usageIds.push(a.usageId, b.usageId);
  });

  after(async () => {
    if (!lib) return;
    const { db, t, inArray } = lib;
    const done = [a, b].filter(Boolean);
    if (usageIds.length) await db.delete(t.aiUsageLog).where(inArray(t.aiUsageLog.id, usageIds));
    if (done.length) await db.delete(t.authUsers).where(inArray(t.authUsers.id, done.map((w) => w.userId)));
    if (done.length) await db.delete(t.tenants).where(inArray(t.tenants.id, done.map((w) => w.tenantId)));
    await lib.pool.end();
  });

  /** Rows per tenant table for one workspace, read on the owner connection (no RLS). */
  async function counts(tenantId: string) {
    const { db, t, eq, count } = lib;
    const tables = { apps: t.apps, collections: t.collections, fields: t.fields, records: t.records, deletedRecords: t.deletedRecords, components: t.components, captures: t.captures, conversations: t.conversations, templates: t.templates };
    const out: Record<string, number> = {};
    for (const [name, table] of Object.entries(tables)) {
      const [row] = await db.select({ n: count() }).from(table).where(eq(table.tenantId, tenantId));
      out[name] = row.n;
    }
    const [tenant] = await db.select({ n: count() }).from(t.tenants).where(eq(t.tenants.id, tenantId));
    return { ...out, tenants: tenant.n };
  }

  const usageRow = async (id: number) => (await lib.db.select().from(lib.t.aiUsageLog).where(lib.eq(lib.t.aiUsageLog.id, id)))[0];

  test("a failing bucket stops it before anything in the database changes", async () => {
    const before = await counts(a.tenantId);
    const failing = { deleteObjectsByPrefix: async () => Promise.reject(new Error("bucket down")) };
    await assert.rejects(lib.deleteAccountData(a.userId, a.tenantId, failing), /bucket down/);
    assert.deepEqual(await counts(a.tenantId), before);
    assert.ok((await usageRow(a.usageId)).payload);
  });

  test("the shared demo tenant is refused", async () => {
    const { db, t, eq } = lib;
    const [holder] = await db.select({ id: t.authUsers.id }).from(t.authUsers).where(eq(t.authUsers.tenantId, lib.DEMO_TENANT_ID)).limit(1);
    let userId = holder?.id;
    const made = !userId;
    if (made) {
      await db.insert(t.tenants).values({ id: lib.DEMO_TENANT_ID, name: "Demo" }).onConflictDoNothing();
      userId = `test-del-demo-${randomUUID()}`;
      await db.insert(t.authUsers).values({ id: userId, name: "demo", email: `${userId}@test.invalid`, tenantId: lib.DEMO_TENANT_ID });
    }
    const prefixes: string[] = [];
    try {
      await assert.rejects(lib.deleteAccountData(userId!, null, { deleteObjectsByPrefix: async (p) => (prefixes.push(p), 0) }), /demo/);
      assert.deepEqual(prefixes, []);
    } finally {
      if (made) await db.delete(t.authUsers).where(eq(t.authUsers.id, userId!));
    }
  });

  test("A's files, workspace and logged payloads go; B is untouched", async () => {
    const bBefore = await counts(b.tenantId);
    const bUsage = await usageRow(b.usageId);
    const prefixes: string[] = [];
    // A stale session tenant is ignored: the stored auth_users.tenant_id decides.
    const out = await lib.deleteAccountData(a.userId, b.tenantId, { deleteObjectsByPrefix: async (p) => (prefixes.push(p), 3) });
    assert.deepEqual(out, { objects: 3 });
    assert.deepEqual(prefixes, [`${a.tenantId}/`]);

    const after = await counts(a.tenantId);
    for (const [table, n] of Object.entries(after)) assert.equal(n, 0, `${table} still has rows for A`);
    const aUsage = await usageRow(a.usageId);
    assert.equal(aUsage.payload, null);
    assert.equal(aUsage.error, null);
    assert.equal(aUsage.model, "qwen-test", "the cost row itself stays");

    assert.deepEqual(await counts(b.tenantId), bBefore);
    assert.deepEqual(await usageRow(b.usageId), bUsage);
  });
});
