/**
 * A new account's workspace comes with To-do (round 93, the founder's 6 Dec "To-do in, Expenses after setup";
 * src/lib/templates/new-workspace.ts): the call that makes the workspace adds one To-do through adoptTemplate; a second
 * call adds nothing; first calls at once make one workspace and one To-do, and none of them answers before it is
 * there; a workspace that already existed gets nothing; ensureWorkspace (scripts, seeds) stays bare.
 *
 * Needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts).
 * Writes Storelah's default templates as the seed does (upsertDefaults, no retiring) so "todo" can be adopted.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

async function load() {
  const [client, t, drizzle, workspace, account, seed] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/db/workspace"),
    import("@/lib/templates/new-workspace"),
    import("../../scripts/templates-seed"),
  ]);
  return { ...client, t, ...drizzle, ...workspace, ...account, ...seed };
}
type Lib = Awaited<ReturnType<typeof load>>;

describe("a new account's workspace comes with To-do", { skip }, () => {
  let lib: Lib;
  const users: string[] = [];

  before(async () => {
    lib = await load();
    await lib.upsertDefaults({ log: false });
  });

  after(async () => {
    if (!lib) return;
    const { db, t, inArray, isNotNull, and } = lib;
    if (users.length) {
      const rows = await db
        .select({ tenantId: t.authUsers.tenantId })
        .from(t.authUsers)
        .where(and(inArray(t.authUsers.id, users), isNotNull(t.authUsers.tenantId)));
      await db.delete(t.authUsers).where(inArray(t.authUsers.id, users));
      const tenants = rows.map((r) => r.tenantId).filter((id): id is string => !!id);
      if (tenants.length) await db.delete(t.tenants).where(inArray(t.tenants.id, tenants));
    }
    await db.$client.end();
  });

  async function newUser(name: string): Promise<string> {
    const id = `test-${name}-${randomUUID()}`;
    users.push(id);
    await lib.db.insert(lib.t.authUsers).values({ id, name, email: `${id}@test.invalid` });
    return id;
  }

  /** The workspace's apps, as the owner sees them: each one's template. */
  async function templatesIn(tenantId: string): Promise<(string | null)[]> {
    const { db, t, eq } = lib;
    const rows = await db.select({ templateSlug: t.apps.templateSlug }).from(t.apps).where(eq(t.apps.tenantId, tenantId));
    return rows.map((r) => r.templateSlug);
  }

  test("a new workspace has exactly one To-do; calling again adds nothing", async () => {
    const user = await newUser("todo-new");
    const tenantId = await lib.accountWorkspace(user, "New");
    assert.deepEqual(await templatesIn(tenantId), [lib.NEW_WORKSPACE_TEMPLATE]);
    assert.equal(await lib.accountWorkspace(user, "New"), tenantId);
    assert.deepEqual(await templatesIn(tenantId), [lib.NEW_WORKSPACE_TEMPLATE]);
  });

  test("first calls at once: one workspace, one To-do, there before any of them answers", async () => {
    const user = await newUser("todo-race");
    // Every call checks the apps as soon as it answers: none may answer before To-do is made.
    const got = await Promise.all(
      Array.from({ length: 5 }, async () => {
        const tenantId = await lib.accountWorkspace(user, "Race");
        return { tenantId, apps: await templatesIn(tenantId) };
      }),
    );
    const tenantId = got[0].tenantId;
    for (const g of got) {
      assert.equal(g.tenantId, tenantId);
      assert.deepEqual(g.apps, [lib.NEW_WORKSPACE_TEMPLATE]);
    }
    assert.deepEqual(await templatesIn(tenantId), [lib.NEW_WORKSPACE_TEMPLATE]);
  });

  test("a workspace that already existed gets nothing, and ensureWorkspace's is bare", async () => {
    const user = await newUser("todo-old");
    const tenantId = await lib.ensureWorkspace(user, "Old");
    assert.deepEqual(await templatesIn(tenantId), []);
    assert.equal(await lib.accountWorkspace(user, "Old"), tenantId);
    assert.deepEqual(await templatesIn(tenantId), []);
  });

  test("claimWorkspace says made once: the one winner among first calls at once", async () => {
    const user = await newUser("todo-claim");
    const got = await Promise.all(Array.from({ length: 5 }, () => lib.claimWorkspace(user, "Claim")));
    assert.equal(new Set(got.map((g) => g.tenantId)).size, 1);
    assert.equal(got.filter((g) => g.created).length, 1);
  });
});
