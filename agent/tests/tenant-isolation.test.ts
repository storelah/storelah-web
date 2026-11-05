/**
 * Each person's data is their own: user A cannot read or change user B's apps, captures, records, fields or
 * conversations through the data layer (src/lib/*, all of it through withTenant, so Postgres row-level security
 * decides), nor hang a row of their own under B's table (the parent checks in the tenant policies). And the
 * boundary itself holds: no second user can be put in a workspace (unique auth_users.tenant_id, schema.ts),
 * ensureWorkspace makes exactly one workspace under concurrent first requests, and the data layer names the tenant
 * in every query, so even with RLS bypassed nothing of B's is reached.
 *
 * Needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set. Use a throwaway database: the
 * test creates two workspaces and deletes them (and everything under them) when it ends. For example:
 *   docker run -d --rm --name storelah-test-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=storelah_test -p 5499:5432 postgres:17
 *   DATABASE_DIRECT_URL=postgres://postgres:postgres@localhost:5499/storelah_test pnpm db:migrate
 *   TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5499/storelah_test pnpm agent:test
 * Use a Postgres server of its own, never a second database on the dev server: roles are server-wide, and the
 * "RLS bypassed" test sets BYPASSRLS on app_user for its duration, which would switch RLS off for every database on
 * that server (and leave it off if the run is killed before its finally).
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

/** Postgres's SQLSTATE for an error (drizzle wraps the driver's error as its cause). */
const pgCode = (e: unknown) => ((e as { cause?: { code?: string } }).cause ?? (e as { code?: string }))?.code;

/** A write Postgres refused under a row-level security policy (drizzle wraps the driver's error as its cause). */
const refusedByRls = (e: unknown) => /row-level security/.test(String((e as { cause?: unknown }).cause ?? e));

type Lib = Awaited<ReturnType<typeof load>>;
async function load() {
  const [{ db, withTenant }, t, drizzle, apps, jobs, pipeline, trash, schemaEdit, conversations, records, recordsLists, tenant] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/apps"),
    import("@/lib/ingest/capture-jobs"),
    import("@/lib/ai/pipeline"),
    import("@/lib/record-trash"),
    import("@/lib/schema-edit"),
    import("@/lib/conversations"),
    import("@/lib/records"),
    import("@/lib/records-lists"),
    import("@/lib/db/workspace"),
  ]);
  return { db, withTenant, t, ...drizzle, apps, jobs, pipeline, trash, schemaEdit, conversations, records, recordsLists, tenant };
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
    await tx.insert(t.fields).values({ tenantId, collectionId: col.id, key: "item", label: "Item", description: "Item", type: "text" });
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
  /** Users and tenants the one-tenant-per-user tests make, removed with the workspaces. */
  const extraUsers: string[] = [];
  const extraTenants: string[] = [];

  before(async () => {
    lib = await load();
    a = await workspace(lib, "a");
    b = await workspace(lib, "b");
  });

  after(async () => {
    if (!lib) return;
    const done = [a, b].filter(Boolean);
    const users = [...done.map((w) => w.userId), ...extraUsers];
    const tenantIds = [...done.map((w) => w.tenantId), ...extraTenants];
    if (users.length) await lib.db.delete(lib.t.authUsers).where(lib.inArray(lib.t.authUsers.id, users));
    if (tenantIds.length) await lib.db.delete(lib.t.tenants).where(lib.inArray(lib.t.tenants.id, tenantIds));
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
    // What POST /api/captures/[id] reads before counting a confirm against the quota: B's capture is not found for A.
    assert.equal(await lib.pipeline.heldCaptureState(a.tenantId, b.captureId), null);
    assert.equal(await lib.pipeline.heldCaptureState(b.tenantId, b.captureId), "held");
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
    assert.equal(await lib.trash.trashRecords(a.tenantId, b.collectionId, [b.recordId], "person"), null);
    // A row claiming B's workspace is refused by the policy's WITH CHECK.
    await assert.rejects(withTenant(a.tenantId, (tx) => tx.insert(t.records).values({ tenantId: b.tenantId, collectionId: b.collectionId, data: { item: "x" } })));
    assert.deepEqual(await bAsItIs(), before);
  });

  test("A's own rows cannot be hung under B's table or app (the foreign key alone would allow it)", async () => {
    const { withTenant, t } = lib;
    const before = await bAsItIs();
    await assert.rejects(withTenant(a.tenantId, (tx) => tx.insert(t.records).values({ tenantId: a.tenantId, collectionId: b.collectionId, data: { item: "x" } })), refusedByRls);
    await assert.rejects(withTenant(a.tenantId, (tx) => tx.insert(t.fields).values({ tenantId: a.tenantId, collectionId: b.collectionId, key: "planted", label: "Planted", description: "Planted", type: "text" })), refusedByRls);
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

  test("one user, one tenant: a second user can never be put in A's workspace (unique auth_users.tenant_id)", async () => {
    const { db, t, eq } = lib;
    const intruder = `test-intruder-${randomUUID()}`;
    extraUsers.push(intruder);
    // Joining A's workspace at sign-up is refused...
    await assert.rejects(db.insert(t.authUsers).values({ id: intruder, name: "intruder", email: `${intruder}@test.invalid`, tenantId: a.tenantId }), (e) => pgCode(e) === "23505");
    // ...and so is moving an existing user into it later (what migration 0012's backfill did).
    await db.insert(t.authUsers).values({ id: intruder, name: "intruder", email: `${intruder}@test.invalid` });
    await assert.rejects(db.update(t.authUsers).set({ tenantId: a.tenantId }).where(eq(t.authUsers.id, intruder)), (e) => pgCode(e) === "23505");
    // Any number of users may still be without a workspace (null is not a tenant).
    const other = `test-nowork-${randomUUID()}`;
    extraUsers.push(other);
    await db.insert(t.authUsers).values({ id: other, name: "nowork", email: `${other}@test.invalid` });
  });

  test("ensureWorkspace: two first requests at once make one workspace, and each user gets their own", async () => {
    const { db, t, eq, inArray } = lib;
    const [u1, u2] = [`test-ws1-${randomUUID()}`, `test-ws2-${randomUUID()}`];
    extraUsers.push(u1, u2);
    await db.insert(t.authUsers).values([
      { id: u1, name: u1, email: `${u1}@test.invalid` },
      { id: u2, name: u2, email: `${u2}@test.invalid` },
    ]);
    const got = await Promise.all([u1, u1, u1, u1, u2].map((u) => lib.tenant.ensureWorkspace(u, u)));
    extraTenants.push(...new Set(got));
    const [t1, , , , t2] = got;
    assert.deepEqual(got.slice(0, 4), [t1, t1, t1, t1]);
    assert.notEqual(t1, t2);
    const rows = await db.select({ id: t.authUsers.id, tenantId: t.authUsers.tenantId }).from(t.authUsers).where(inArray(t.authUsers.id, [u1, u2]));
    assert.deepEqual(
      new Map(rows.map((r) => [r.id, r.tenantId])),
      new Map([
        [u1, t1],
        [u2, t2],
      ]),
    );
    // No orphaned second workspace for u1.
    const named = await db.select({ id: t.tenants.id }).from(t.tenants).where(eq(t.tenants.name, `${u1}'s workspace`));
    assert.deepEqual(
      named.map((r) => r.id),
      [t1],
    );
  });

  test("explicit tenant filters: with RLS bypassed, A's reads and writes still never reach B's rows", async () => {
    const { db, t, sql } = lib;
    // A processing capture of B's, routed into B's table, so pendingEntries has something of B's to (not) find.
    await db.insert(t.captures).values({ tenantId: b.tenantId, kind: "text", status: "processing", stage: "routed", transcript: "b pending", collectionId: b.collectionId });
    const before = await bAsItIs();
    // app_user is the role withTenant switches to; BYPASSRLS turns every policy off, leaving only the queries' own filters.
    await db.execute(sql`alter role app_user bypassrls`);
    try {
      const { apps, records, recordsLists, conversations, jobs, trash, schemaEdit, pipeline } = lib;
      assert.deepEqual(
        (await apps.listApps(a.tenantId)).map((x) => x.id),
        [a.appId],
      );
      assert.deepEqual(
        (await apps.listCollections(a.tenantId)).map((c) => c.id),
        [a.collectionId],
      );
      assert.deepEqual(await apps.listCollections(a.tenantId, b.appId), []);
      assert.equal(await apps.getAppBundle(a.tenantId, b.slug), null);
      const own = await apps.getAppBundle(a.tenantId, a.slug);
      assert.deepEqual(
        own?.collections.map((c) => c.id),
        [a.collectionId],
      );
      assert.equal(await apps.getCollectionContext(a.tenantId, b.collectionId), null);
      assert.deepEqual(
        (await apps.captureLog(a.tenantId)).rows.map((r) => r.id),
        [a.captureId],
      );
      assert.deepEqual((await apps.captureLog(a.tenantId, { appId: b.appId })).rows, []);
      assert.deepEqual(await apps.pendingEntries(a.tenantId, b.collectionId), []);
      assert.equal(await apps.captureMediaKey(a.tenantId, b.captureId), null);
      assert.equal(await jobs.captureView(a.tenantId, b.captureId), null);
      // A's held capture offers only A's tables as places to save it.
      const view = await jobs.captureView(a.tenantId, a.captureId);
      assert.deepEqual(
        view?.places?.map((p) => p.collectionId),
        [a.collectionId],
      );
      // Record reads handed B's collection (as a forged id would be): nothing of B's comes back.
      const bCol = { id: b.collectionId, dateFieldKey: null, fields: before.fields };
      assert.equal(await records.countRecords(a.tenantId, b.collectionId), 0);
      assert.deepEqual((await records.tablePage(a.tenantId, bCol, { collection: "sales", columns: ["item"] })).rows, []);
      assert.equal(await records.summaryValue(a.tenantId, bCol, { aggregate: "count", period: "all" }), 0);
      assert.equal((await recordsLists.fieldValuesById(a.tenantId, bCol, [b.recordId], "item")).size, 0);
      assert.deepEqual(await conversations.listConversations(a.tenantId, b.userId), []);
      assert.equal(await conversations.getConversation(a.tenantId, b.userId, b.conversationId), null);
      // Writes aimed at B's rows find nothing to change.
      assert.equal(await apps.deleteApp(a.tenantId, b.slug), false);
      assert.deepEqual(await apps.updateAppAppearance(a.tenantId, b.slug, { name: "taken over" }), []);
      assert.equal(await trash.trashRecords(a.tenantId, b.collectionId, [b.recordId], "person"), null);
      assert.equal((await schemaEdit.addField(a.tenantId, b.collectionId, { label: "Planted", type: "text" })).ok, false);
      await assert.rejects(pipeline.discardCapture(a.tenantId, b.captureId), /not awaiting confirmation/);
    } finally {
      await db.execute(sql`alter role app_user nobypassrls`);
    }
    assert.deepEqual(await bAsItIs(), before);
  });
});
