/**
 * Deleting an app removes its recordings too (src/lib/apps.ts deleteApp), as the delete dialog promises: captures
 * filed into its tables or sent from inside it, with their audio in the bucket. No FK does this (captures.collection_id
 * is ON DELETE SET NULL, captures.app_id has none), so before the fix they stayed in Notifications as "Unsaved" entries
 * marked saved, with a table that "no longer exists". A held capture that was only suggested one of its tables is kept
 * (it can still go to another app), and nothing of another app is touched, including a capture recorded inside the
 * deleted app but filed into another app's table (its app_id stays the app it was recorded in).
 *
 * Needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts).
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
if (url) process.env.DATABASE_URL = url;

async function load() {
  const [{ db, withTenant }, t, drizzle, apps] = await Promise.all([import("@/lib/db/client"), import("@/lib/db/schema"), import("drizzle-orm"), import("@/lib/apps")]);
  return { db, withTenant, t, ...drizzle, apps };
}
type Lib = Awaited<ReturnType<typeof load>>;

describe("deleting an app removes its recordings", { skip }, () => {
  let lib: Lib;
  let tenantId: string;
  let userId: string;

  before(async () => {
    lib = await load();
    const [tenant] = await lib.db.insert(lib.t.tenants).values({ name: "app-delete workspace" }).returning({ id: lib.t.tenants.id });
    tenantId = tenant.id;
    userId = `test-app-delete-${randomUUID()}`;
    await lib.db.insert(lib.t.authUsers).values({ id: userId, name: "app-delete", email: `${userId}@test.invalid`, tenantId });
  });

  after(async () => {
    if (!lib) return;
    if (userId) await lib.db.delete(lib.t.authUsers).where(lib.eq(lib.t.authUsers.id, userId));
    if (tenantId) await lib.db.delete(lib.t.tenants).where(lib.eq(lib.t.tenants.id, tenantId));
    await lib.db.$client.end();
  });

  /** Two apps, each with a table and a saved voice capture; the first also has a capture sent from inside it and a held one. */
  async function seed() {
    const { withTenant, t } = lib;
    return withTenant(tenantId, async (tx) => {
      const app = async (name: string) => {
        const [a] = await tx.insert(t.apps).values({ tenantId, slug: `${name}-${randomUUID().slice(0, 8)}`, name, prompt: name }).returning({ id: t.apps.id, slug: t.apps.slug });
        const [c] = await tx.insert(t.collections).values({ tenantId, appId: a.id, key: "books", label: "Books" }).returning({ id: t.collections.id });
        return { ...a, collectionId: c.id };
      };
      const reading = await app("Reading");
      const other = await app("Other");
      const capture = async (values: Partial<typeof t.captures.$inferInsert>) =>
        (await tx.insert(t.captures).values({ tenantId, kind: "text", status: "saved", transcript: "Finished Atomic Habits", ...values }).returning({ id: t.captures.id }))[0].id;
      const ids = {
        saved: await capture({ kind: "voice", mediaKey: `${tenantId}/captures/saved.m4a`, collectionId: reading.collectionId }),
        fromInside: await capture({ status: "failed", appId: reading.id, mediaKey: `${tenantId}/captures/inside.m4a` }),
        held: await capture({ status: "needs_confirmation", collectionId: reading.collectionId }),
        otherApp: await capture({ kind: "voice", mediaKey: `${tenantId}/captures/other.m4a`, collectionId: other.collectionId }),
        filedElsewhere: await capture({ kind: "voice", appId: reading.id, mediaKey: `${tenantId}/captures/elsewhere.m4a`, collectionId: other.collectionId }),
      };
      return { reading, other, ids };
    });
  }

  const captureIds = async () => (await lib.db.select({ id: lib.t.captures.id }).from(lib.t.captures).where(lib.eq(lib.t.captures.tenantId, tenantId))).map((r) => r.id).sort();

  test("a failing bucket keeps the app and its recordings", async () => {
    const { reading } = await seed();
    const before = await captureIds();
    const failing = { deleteObjects: async () => Promise.reject(new Error("bucket down")) };
    await assert.rejects(lib.apps.deleteApp(tenantId, reading.slug, failing), /bucket down/);
    assert.deepEqual(await captureIds(), before);
    assert.ok(await lib.apps.getAppBundle(tenantId, reading.slug));
  });

  test("its captures and their audio go; a held one and another app's stay", async () => {
    const { reading, ids } = await seed();
    const deleted: string[][] = [];
    assert.equal(await lib.apps.deleteApp(tenantId, reading.slug, { deleteObjects: async (keys) => (deleted.push(keys), keys.length) }), true);
    assert.deepEqual(deleted.map((k) => [...k].sort()), [[`${tenantId}/captures/inside.m4a`, `${tenantId}/captures/saved.m4a`]]);
    const left = await captureIds();
    assert.ok(!left.includes(ids.saved) && !left.includes(ids.fromInside), "the app's captures are gone");
    assert.ok(left.includes(ids.held) && left.includes(ids.otherApp), "the held capture and the other app's capture stay");
    assert.ok(left.includes(ids.filedElsewhere), "a capture recorded here but filed into another app's table stays");
    assert.equal(await lib.apps.getAppBundle(tenantId, reading.slug), null);
  });
});
