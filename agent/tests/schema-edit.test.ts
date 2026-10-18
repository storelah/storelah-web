/**
 * Adding a column (src/lib/schema-edit.ts): a name the table already uses is refused, whatever its case, and choices
 * that differ only by case or spacing are one choice. Before, both went in: a second "Place" column (key place_2) and
 * a select with "Home" (home) and "home" (home_2).
 *
 * Needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts).
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

describe("addField: names a person reads as the same", { skip }, () => {
  let lib: Awaited<ReturnType<typeof load>>;
  let tenantId: string;
  let collectionId: string;

  async function load() {
    const [{ db, withTenant }, t, { eq }, schemaEdit] = await Promise.all([
      import("@/lib/db/client"),
      import("@/lib/db/schema"),
      import("drizzle-orm"),
      import("@/lib/schema-edit"),
    ]);
    return { db, withTenant, t, eq, schemaEdit };
  }

  before(async () => {
    lib = await load();
    const { db, withTenant, t } = lib;
    const [tenant] = await db.insert(t.tenants).values({ name: "schema-edit test" }).returning({ id: t.tenants.id });
    tenantId = tenant.id;
    collectionId = await withTenant(tenantId, async (tx) => {
      const [app] = await tx.insert(t.apps).values({ tenantId, slug: `places-${tenantId.slice(0, 8)}`, name: "Places", prompt: "where I spend" }).returning({ id: t.apps.id });
      const [col] = await tx.insert(t.collections).values({ tenantId, appId: app.id, key: "spends", label: "Spends" }).returning({ id: t.collections.id });
      await tx.insert(t.fields).values({ tenantId, collectionId: col.id, key: "item", label: "Item", type: "text" });
      return col.id;
    });
  });

  after(async () => {
    if (!lib) return;
    if (tenantId) await lib.db.delete(lib.t.tenants).where(lib.eq(lib.t.tenants.id, tenantId));
    await lib.db.$client.end();
  });

  test("choices that differ only by case or spacing are kept once, in the first spelling", async () => {
    const added = await lib.schemaEdit.addField(tenantId, collectionId, { label: "Place", type: "select", choices: ["Home", " Office ", "home", "OFFICE", "Outside"] });
    assert.ok(added.ok, JSON.stringify(added));
    assert.deepEqual(added.field.options.choices, [
      { value: "home", label: "Home" },
      { value: "office", label: "Office" },
      { value: "outside", label: "Outside" },
    ]);
  });

  test("two choices that are one choice in another case are not enough for a choice column", async () => {
    const added = await lib.schemaEdit.addField(tenantId, collectionId, { label: "Kind", type: "select", choices: ["Home", "home"] });
    assert.deepEqual(added, { ok: false, error: "A choice column needs at least 2 choices." });
  });

  test("a name the table already uses is refused, whatever its case or spacing", async () => {
    for (const label of ["Place", "place", "  PLACE ", "item"]) {
      const added = await lib.schemaEdit.addField(tenantId, collectionId, { label, type: "text" });
      assert.equal(added.ok, false, label);
      assert.match(added.ok ? "" : added.error, /already has a column called "(Place|Item)"/, label);
    }
    const fields = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.fields).where(lib.eq(lib.t.fields.collectionId, collectionId)));
    assert.deepEqual(fields.map((f) => f.key).sort(), ["item", "place"]);
  });
});
