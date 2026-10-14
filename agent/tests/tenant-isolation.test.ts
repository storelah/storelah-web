/**
 * Each person's data is their own: user A cannot read or change user B's apps, captures, records, fields or
 * conversations through the data layer (src/lib/*, all of it through withTenant, so Postgres row-level security
 * decides), nor hang a row of their own under B's table (the parent checks in the tenant policies, 0030).
 *
 * Needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set. Use a throwaway database: the
 * test creates two workspaces and deletes them (and everything under them) when it ends. For example:
 *   docker run -d --rm --name storelah-test-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=storelah_test -p 5499:5432 postgres:17
 *   DATABASE_DIRECT_URL=postgres://postgres:postgres@localhost:5499/storelah_test pnpm db:migrate
 *   TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5499/storelah_test pnpm agent:test
 * (A fresh server: the migrations create the app_user role, so a second database on the dev server does not migrate.)
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

/** A write Postgres refused under a row-level security policy (drizzle wraps the driver's error as its cause). */
const refusedByRls = (e: unknown) => /row-level security/.test(String((e as { cause?: unknown }).cause ?? e));

type Lib = Awaited<ReturnType<typeof load>>;
async function load() {
  const [{ db, withTenant }, t, drizzle, apps, jobs, pipeline, trash, schemaEdit, conversations] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/apps"),
    import("@/lib/ingest/capture-jobs"),
    import("@/lib/ai/pipeline"),
    import("@/lib/record-trash"),
    import("@/lib/schema-edit"),
    import("@/lib/conversations"),
  ]);
  return { db, withTenant, t, ...drizzle, apps, jobs, pipeline, trash, schemaEdit, conversations };
}

/** One person's workspace with one app, table, field, entry, held capture and conversation. */
type Workspace = { tenantId: string; userId: string; appId: string; slug: string; collectionId: string; recordId: string; captureId: string; conversationId: string };

async function workspace(lib: Lib, name: string): Promise<Workspace> {
  const { db, withTenant, t } = lib;
  const [tenant] = await db.insert(t.tenants).values({ name: `${name}'s workspace` }).returning({ id: t.tenants.id });
  const tenantId = tenant.id;
  const userId = `test-${name}-${randomUUID()}`;
  await db.insert(t.authUsers).values({ id: userId, name, email: `${userId}@test.invalid`, tenantId });
  const slug = `shop-${name}-${randomUUID().slice(0, 8)}`;
  const conversationId = randomUUID();
  return withTenant(tenantId, async (tx) => {
    const [app] = await tx.insert(t.apps).values({ tenantId, slug, name: `${name}'s shop`, prompt: "a shop" }).returning({ id: t.apps.id });
    const [col] = await tx.insert(t.collections).values({ tenantId, appId: app.id, key: "sales", label: "Sales" }).returning({ id: t.collections.id });
    await tx.insert(t.fields).values({ tenantId, collectionId: col.id, key: "item", label: "Item", type: "text" });
    const [rec] = await tx.insert(t.records).values({ tenantId, collectionId: col.id, data: { item: `${name}'s secret` } }).returning({ id: t.records.id });
    const [cap] = await tx
      .insert(t.captures)
      .values({ tenantId, kind: "text", status: "needs_confirmation", transcript: `${name} sold a thing`, collectionId: col.id, entries: [{ item: "thing" }] })
      .returning({ id: t.captures.id });
    await tx.insert(t.conversations).values({ id: conversationId, tenantId, userId, title: `${name}'s chat`, messages: [] });
    return { tenantId, userId, appId: app.id, slug, collectionId: col.id, recordId: rec.id, captureId: cap.id, conversationId };
  });
}

describe("one user cannot reach another user's data", { skip }, () => {
  let lib: Lib;
  let a: Workspace;
  let b: Workspace;

  before(async () => {
    lib = await load();
    a = await workspace(lib, "a");
    b = await workspace(lib, "b");
  });

  after(async () => {
    if (!lib) return;
    const done = [a, b].filter(Boolean);
    if (done.length) {
      await lib.db.delete(lib.t.authUsers).where(lib.inArray(lib.t.authUsers.id, done.map((w) => w.userId)));
      await lib.db.delete(lib.t.tenants).where(lib.inArray(lib.t.tenants.id, done.map((w) => w.tenantId)));
    }
    await lib.db.$client.end();
  });

  /** B's rows as the owner sees them (no RLS): the ground truth that nothing of B's changed. */
  async function bAsItIs() {
    const { db, t, eq } = lib;
    const [app] = await db.select().from(t.apps).where(eq(t.apps.id, b.appId));
    const [rec] = await db.select().from(t.records).where(eq(t.records.id, b.recordId));
    const [cap] = await db.select().from(t.captures).where(eq(t.captures.id, b.captureId));
    const fields = await db.select().from(t.fields).where(eq(t.fields.collectionId, b.collectionId));
    const [conv] = await db.select().from(t.conversations).where(eq(t.conversations.id, b.conversationId));
    return { app, rec, cap, fields, conv };
  }

  test("apps: A lists and opens only A's; B's app is not found, and deleting it does nothing", async () => {
    const before = await bAsItIs();
    const listed = await lib.apps.listApps(a.tenantId);
    assert.deepEqual(
      listed.map((x) => x.id),
      [a.appId],
    );
    assert.equal(await lib.apps.getAppBundle(a.tenantId, b.slug), null);
    assert.ok(await lib.apps.getAppBundle(a.tenantId, a.slug));
    assert.equal(await lib.apps.getCollectionContext(a.tenantId, b.collectionId), null);
    assert.equal(await lib.apps.deleteApp(a.tenantId, b.slug), false);
    assert.deepEqual(await bAsItIs(), before);
  });

  test("captures: A cannot see, confirm or discard B's capture", async () => {
    const before = await bAsItIs();
    assert.equal(await lib.jobs.captureView(a.tenantId, b.captureId), null);
    const log = await lib.apps.captureLog(a.tenantId);
    assert.deepEqual(
      log.rows.map((r) => r.id),
      [a.captureId],
    );
    assert.equal(await lib.apps.captureMediaKey(a.tenantId, b.captureId), null);
    await assert.rejects(lib.pipeline.confirmCapture(a.tenantId, b.captureId, [{ item: "stolen" }], a.collectionId), /not awaiting confirmation/);
    await assert.rejects(lib.pipeline.discardCapture(a.tenantId, b.captureId), /not awaiting confirmation/);
    // A's own held capture cannot be saved into B's table either.
    const into = await lib.pipeline.confirmCapture(a.tenantId, a.captureId, [{ item: "planted" }], b.collectionId);
    assert.equal(into.ok, false);
    assert.deepEqual(await bAsItIs(), before);
  });

  test("records: A cannot read, change, delete or add to B's entries", async () => {
    const { withTenant, t, eq } = lib;
    const before = await bAsItIs();
    const seen = await withTenant(a.tenantId, (tx) => tx.select().from(t.records).where(eq(t.records.id, b.recordId)));
    assert.deepEqual(seen, []);
    const all = await withTenant(a.tenantId, (tx) => tx.select({ id: t.records.id }).from(t.records));
    assert.deepEqual(
      all.map((r) => r.id),
      [a.recordId],
    );
    const changed = await withTenant(a.tenantId, (tx) => tx.update(t.records).set({ data: { item: "changed" } }).where(eq(t.records.id, b.recordId)).returning());
    assert.deepEqual(changed, []);
    assert.equal(await lib.trash.trashRecords(a.tenantId, b.collectionId, [b.recordId]), null);
    // A row claiming B's workspace is refused by the policy's WITH CHECK.
    await assert.rejects(withTenant(a.tenantId, (tx) => tx.insert(t.records).values({ tenantId: b.tenantId, collectionId: b.collectionId, data: { item: "x" } })));
    assert.deepEqual(await bAsItIs(), before);
  });

  test("A's own rows cannot be hung under B's table or app (the foreign key alone would allow it)", async () => {
    const { withTenant, t } = lib;
    const before = await bAsItIs();
    await assert.rejects(withTenant(a.tenantId, (tx) => tx.insert(t.records).values({ tenantId: a.tenantId, collectionId: b.collectionId, data: { item: "x" } })), refusedByRls);
    await assert.rejects(withTenant(a.tenantId, (tx) => tx.insert(t.fields).values({ tenantId: a.tenantId, collectionId: b.collectionId, key: "planted", label: "Planted", type: "text" })), refusedByRls);
    await assert.rejects(withTenant(a.tenantId, (tx) => tx.insert(t.collections).values({ tenantId: a.tenantId, appId: b.appId, key: "planted", label: "Planted" })), refusedByRls);
    await assert.rejects(withTenant(a.tenantId, (tx) => tx.insert(t.components).values({ tenantId: a.tenantId, appId: b.appId, type: "table", version: 1, config: {} })), refusedByRls);
    const added = await lib.schemaEdit.addField(a.tenantId, b.collectionId, { label: "Planted", type: "text" });
    assert.equal(added.ok, false);
    // The same writes into A's own table and app still work.
    await withTenant(a.tenantId, (tx) => tx.insert(t.records).values({ tenantId: a.tenantId, collectionId: a.collectionId, data: { item: "mine" } }));
    assert.deepEqual(await bAsItIs(), before);
  });

  test("conversations: A cannot open or overwrite B's", async () => {
    const before = await bAsItIs();
    assert.equal(await lib.conversations.getConversation(a.tenantId, a.userId, b.conversationId), null);
    assert.equal(await lib.conversations.getConversation(a.tenantId, b.userId, b.conversationId), null);
    assert.deepEqual(await lib.conversations.listConversations(a.tenantId, b.userId), []);
    await lib.conversations.saveConversation(a.tenantId, a.userId, b.conversationId, []).catch(() => {});
    assert.deepEqual(await bAsItIs(), before);
  });
});
