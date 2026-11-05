/**
 * An app holds at most MAX_TABLES_PER_APP tables. packages/shared/test/domain.test.ts pins the number and the checks an
 * app is built through; this covers what reads it from outside the shared package: both build prompts, and the trigger
 * collections_limit (drizzle/0014_collections_limit.sql), the backstop for every path that writes a table. Using the
 * constant here is the point: raising it without a migration fails on the trigger.
 *
 * The trigger's tests need a real, migrated Postgres, so they are skipped unless TEST_DATABASE_URL is set (see
 * tenant-isolation.test.ts).
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { MAX_TABLES_PER_APP, TABLES_FULL_MESSAGE } from "@/lib/limits";
import type { Blueprint } from "@/lib/ai/blueprint";
import { DESIGN_SYSTEM_PROMPT } from "@/prompts/PROMPTS-BUILD-APP/DESIGN/system";
import { buildChatSystemPrompt } from "@/prompts/PROMPTS-BUILD-CHAT/CHAT/system";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

test("both build prompts state the limit", () => {
  assert.match(DESIGN_SYSTEM_PROMPT, new RegExp(`1 to ${MAX_TABLES_PER_APP} collections`));
  assert.match(DESIGN_SYSTEM_PROMPT, new RegExp(`at most ${MAX_TABLES_PER_APP} collections per app`));
  const chat = buildChatSystemPrompt([], { name: "Gym", description: "Workouts", tables: "Workouts", cards: [] });
  assert.match(chat, new RegExp(`At most ${MAX_TABLES_PER_APP} tables`));
});

describe("the collections_limit trigger", { skip }, () => {
  let lib: Awaited<ReturnType<typeof load>>;
  let tenantId: string;

  async function load() {
    const [{ db, withTenant }, t, { and, eq }, { applyBlueprint }, { limitErrorMessage }] = await Promise.all([
      import("@/lib/db/client"),
      import("@/lib/db/schema"),
      import("drizzle-orm"),
      import("@/lib/ai/blueprint"),
      import("@/lib/record-limits"),
    ]);
    return { db, withTenant, t, and, eq, applyBlueprint, limitErrorMessage };
  }

  /** `n` tables as a build or an adoption inserts them: applyBlueprint is the path both take. */
  const blueprint = (n: number): Blueprint => {
    const keys = Array.from({ length: n }, (_, i) => `table_${i + 1}`);
    return {
      app: { name: "Tables", slug: `tables-${randomUUID().slice(0, 8)}`, description: "An app of n tables" },
      collections: keys.map((key) => ({
        key,
        label: key,
        description: `What ${key} keeps.`,
        fields: [{ key: "date", label: "Date", type: "date", description: "When it happened", options: { defaultNow: true } }],
      })),
      components: keys.map((key) => ({ type: "form", version: 1, title: `Add to ${key}`, config: { collection: key, fields: ["date"] } })),
    };
  };

  /** An app of its own holding `n` tables, inserted directly. */
  async function appWith(n: number) {
    const { withTenant, t } = lib;
    return withTenant(tenantId, async (tx) => {
      const [app] = await tx.insert(t.apps).values({ tenantId, slug: `tables-${randomUUID().slice(0, 8)}`, name: "Tables", prompt: "tables" }).returning({ id: t.apps.id });
      for (let i = 0; i < n; i++) await tx.insert(t.collections).values({ tenantId, appId: app.id, key: `table_${i + 1}`, label: `Table ${i + 1}`, position: i });
      return app.id;
    });
  }

  const tableCount = async (appId: string) => {
    const { withTenant, t, eq } = lib;
    return (await withTenant(tenantId, (tx) => tx.select({ id: t.collections.id }).from(t.collections).where(eq(t.collections.appId, appId)))).length;
  };

  /** The refusal of `write`, with the words a person gets and the database's own. */
  async function refusal(write: () => Promise<unknown>) {
    const e = await write().then(
      () => assert.fail("the write should have been refused"),
      (err: unknown) => err,
    );
    const cause = (e as { cause?: { constraint?: string; code?: string; message?: string } }).cause;
    return { words: lib.limitErrorMessage(e), constraint: cause?.constraint, code: cause?.code, raised: cause?.message };
  }

  before(async () => {
    lib = await load();
    const { db, t } = lib;
    const [tenant] = await db.insert(t.tenants).values({ name: "table-limit test" }).returning({ id: t.tenants.id });
    tenantId = tenant.id;
  });

  after(async () => {
    if (!lib) return;
    if (tenantId) await lib.db.delete(lib.t.tenants).where(lib.eq(lib.t.tenants.id, tenantId));
    await lib.db.$client.end();
  });

  test("an app can be built with the limit's number of tables", async () => {
    const { appId } = await lib.applyBlueprint(tenantId, "tables", blueprint(MAX_TABLES_PER_APP));
    assert.equal(await tableCount(appId), MAX_TABLES_PER_APP);
  });

  test("a table past the limit is refused, in the app's words", async () => {
    const { withTenant, t } = lib;
    const appId = await appWith(MAX_TABLES_PER_APP);
    const refused = await refusal(() =>
      withTenant(tenantId, (tx) => tx.insert(t.collections).values({ tenantId, appId, key: "one_more", label: "One more" })),
    );
    assert.deepEqual(refused, {
      words: TABLES_FULL_MESSAGE,
      constraint: "tables_per_app_limit",
      code: "23514",
      raised: `An app can have at most ${MAX_TABLES_PER_APP} tables`,
    });
    assert.equal(await tableCount(appId), MAX_TABLES_PER_APP);
  });

  test("a table up to the limit is allowed on an app that has fewer", async () => {
    const { withTenant, t } = lib;
    const appId = await appWith(MAX_TABLES_PER_APP - 1);
    await withTenant(tenantId, (tx) => tx.insert(t.collections).values({ tenantId, appId, key: "last_one", label: "Last one" }));
    assert.equal(await tableCount(appId), MAX_TABLES_PER_APP);
  });

  test("one statement can't get past it: the trigger sees its earlier rows, and nothing is kept", async () => {
    const { withTenant, t } = lib;
    const appId = await appWith(0);
    const rows = Array.from({ length: MAX_TABLES_PER_APP + 1 }, (_, i) => ({ tenantId, appId, key: `table_${i + 1}`, label: `Table ${i + 1}`, position: i }));
    const refused = await refusal(() => withTenant(tenantId, (tx) => tx.insert(t.collections).values(rows)));
    assert.equal(refused.constraint, "tables_per_app_limit");
    assert.equal(await tableCount(appId), 0);
  });

  test("a build past the limit leaves no app behind", async () => {
    const { withTenant, t, and, eq } = lib;
    const bp = blueprint(MAX_TABLES_PER_APP + 1);
    const refused = await refusal(() => lib.applyBlueprint(tenantId, "tables", bp));
    assert.equal(refused.words, TABLES_FULL_MESSAGE);
    const left = await withTenant(tenantId, (tx) => tx.select({ id: t.apps.id }).from(t.apps).where(and(eq(t.apps.tenantId, tenantId), eq(t.apps.slug, bp.app.slug))));
    assert.deepEqual(left, []);
  });
});
