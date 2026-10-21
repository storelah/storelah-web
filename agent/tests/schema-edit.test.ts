/**
 * Adding a column (src/lib/schema-edit.ts): a name the table already uses is refused, whatever its case, and choices
 * that differ only by case or spacing are one choice. Before, both went in: a second "Place" column (key place_2) and
 * a select with "Home" (home) and "home" (home_2).
 *
 * Every column gets a context (fields.description): the person's own words, else one written for them (the writer is
 * stubbed here, so no model is called), else the label when the writer fails. PATCH's updateFieldContext changes only
 * the context, and ensureFieldContexts fills the blank ones of rows from before the context was mandatory.
 *
 * Needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts).
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

/** A writer that answers without a model, naming the column so a test can tell whose line was stored. */
const written = async (input: { field: { label: string } }) => `Written for ${input.field.label}.`;
const failing = async () => {
  throw new Error("model down");
};

describe("addField: names a person reads as the same", { skip }, () => {
  let lib: Awaited<ReturnType<typeof load>>;
  let tenantId: string;
  let collectionId: string;

  async function load() {
    const [{ db, withTenant }, t, { eq, sql }, schemaEdit] = await Promise.all([
      import("@/lib/db/client"),
      import("@/lib/db/schema"),
      import("drizzle-orm"),
      import("@/lib/schema-edit"),
    ]);
    return { db, withTenant, t, eq, sql, schemaEdit };
  }

  before(async () => {
    lib = await load();
    const { db, withTenant, t } = lib;
    const [tenant] = await db.insert(t.tenants).values({ name: "schema-edit test" }).returning({ id: t.tenants.id });
    tenantId = tenant.id;
    collectionId = await withTenant(tenantId, async (tx) => {
      const [app] = await tx.insert(t.apps).values({ tenantId, slug: `places-${tenantId.slice(0, 8)}`, name: "Places", prompt: "where I spend" }).returning({ id: t.apps.id });
      const [col] = await tx.insert(t.collections).values({ tenantId, appId: app.id, key: "spends", label: "Spends" }).returning({ id: t.collections.id });
      await tx.insert(t.fields).values({ tenantId, collectionId: col.id, key: "item", label: "Item", description: "Item", type: "text" });
      return col.id;
    });
  });

  after(async () => {
    if (!lib) return;
    if (tenantId) await lib.db.delete(lib.t.tenants).where(lib.eq(lib.t.tenants.id, tenantId));
    await lib.db.$client.end();
  });

  test("choices that differ only by case or spacing are kept once, in the first spelling", async () => {
    const added = await lib.schemaEdit.addField(tenantId, collectionId, { label: "Place", type: "select", choices: ["Home", " Office ", "home", "OFFICE", "Outside"] }, written);
    assert.ok(added.ok, JSON.stringify(added));
    assert.deepEqual(added.field.options.choices, [
      { value: "home", label: "Home" },
      { value: "office", label: "Office" },
      { value: "outside", label: "Outside" },
    ]);
  });

  test("two choices that are one choice in another case are not enough for a choice column", async () => {
    const added = await lib.schemaEdit.addField(tenantId, collectionId, { label: "Kind", type: "select", choices: ["Home", "home"] }, written);
    assert.deepEqual(added, { ok: false, error: "A choice column needs at least 2 choices." });
  });

  test("a name the table already uses is refused, whatever its case or spacing", async () => {
    for (const label of ["Place", "place", "  PLACE ", "item"]) {
      const added = await lib.schemaEdit.addField(tenantId, collectionId, { label, type: "text" }, written);
      assert.equal(added.ok, false, label);
      assert.match(added.ok ? "" : added.error, /already has a column called "(Place|Item)"/, label);
    }
    const fields = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.fields).where(lib.eq(lib.t.fields.collectionId, collectionId)));
    assert.deepEqual(fields.map((f) => f.key).sort(), ["item", "place"]);
  });

  test("a column's context: the person's words win, a blank one is written, and a failed writer leaves the label", async () => {
    const own = await lib.schemaEdit.addField(tenantId, collectionId, { label: "Cost", type: "currency", description: "  What it cost  " }, written);
    assert.ok(own.ok, JSON.stringify(own));
    assert.equal(own.field.description, "What it cost");
    const blank = await lib.schemaEdit.addField(tenantId, collectionId, { label: "Shop", type: "text", description: "   " }, written);
    assert.ok(blank.ok, JSON.stringify(blank));
    assert.equal(blank.field.description, "Written for Shop");
    const warn = console.warn;
    console.warn = () => {};
    const fallback = await lib.schemaEdit.addField(tenantId, collectionId, { label: "Paid", type: "boolean" }, failing).finally(() => (console.warn = warn));
    assert.ok(fallback.ok, JSON.stringify(fallback));
    assert.equal(fallback.field.description, "Paid");
  });

  test("updateFieldContext changes only the context; blank writes one; another table's column is not found", async () => {
    const [shop] = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.fields).where(lib.eq(lib.t.fields.key, "shop")));
    const set = await lib.schemaEdit.updateFieldContext(tenantId, collectionId, shop.id, "Where it was bought", written);
    assert.ok(set.ok, JSON.stringify(set));
    assert.deepEqual([set.field.description, set.field.label, set.field.key, set.field.type], ["Where it was bought", "Shop", "shop", "text"]);
    const again = await lib.schemaEdit.updateFieldContext(tenantId, collectionId, shop.id, "  ", written);
    assert.ok(again.ok, JSON.stringify(again));
    assert.equal(again.field.description, "Written for Shop");
    const elsewhere = await lib.schemaEdit.updateFieldContext(tenantId, "00000000-0000-4000-8000-000000000000", shop.id, "x", written);
    assert.deepEqual(elsewhere, { ok: false, error: "Column not found." });
  });

  test("the database refuses an empty context", async () => {
    await assert.rejects(
      lib.withTenant(tenantId, (tx) => tx.insert(lib.t.fields).values({ tenantId, collectionId, key: "blank", label: "Blank", type: "text", description: "" })),
      (e: Error & { cause?: { constraint?: string } }) => (e.cause?.constraint ?? (e as { constraint?: string }).constraint) === "fields_description_nonempty",
    );
  });

  test("ensureFieldContexts fills the blank contexts of rows from before, once, even when run twice at once", async () => {
    const { ensureFieldContexts } = await import("@/lib/ai/field-context");
    // A row from before the constraint: written as the superuser with the check switched off for this statement.
    await lib.db.transaction(async (tx) => {
      await tx.execute(lib.sql`alter table fields drop constraint fields_description_nonempty`);
      await tx.execute(lib.sql`update fields set description = '' where tenant_id = ${tenantId}::uuid and key = 'item'`);
      await tx.execute(lib.sql`alter table fields add constraint fields_description_nonempty check (description <> '') not valid`);
    });
    let calls = 0;
    const counting = async (input: { field: { label: string } }) => {
      calls++;
      return written(input);
    };
    const [a, b] = await Promise.all([ensureFieldContexts(tenantId, collectionId, counting), ensureFieldContexts(tenantId, collectionId, counting)]);
    assert.equal(calls, 1);
    assert.deepEqual(a, b);
    assert.equal(a.find((f) => f.key === "item")?.description, "Written for Item");
    assert.ok(a.every((f) => f.description.trim()));
    const [item] = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.fields).where(lib.eq(lib.t.fields.key, "item")));
    assert.equal(item.description, "Written for Item");
    assert.equal((await ensureFieldContexts(tenantId, collectionId, counting)).length, a.length);
    assert.equal(calls, 1, "nothing blank is left, so no model call");
  });

  test("ensureFieldContexts: a field whose context could not be written is not asked for again for a while (its label stands in)", async () => {
    const { ensureFieldContexts, forgetFieldContextFailures } = await import("@/lib/ai/field-context");
    await lib.db.transaction(async (tx) => {
      await tx.execute(lib.sql`alter table fields drop constraint fields_description_nonempty`);
      await tx.execute(lib.sql`update fields set description = '' where tenant_id = ${tenantId}::uuid and key = 'item'`);
      await tx.execute(lib.sql`alter table fields add constraint fields_description_nonempty check (description <> '') not valid`);
    });
    let asked = 0;
    const failing = async () => {
      asked++;
      throw new Error("timeout");
    };
    const warn = console.warn;
    console.warn = () => {};
    try {
      forgetFieldContextFailures();
      const first = await ensureFieldContexts(tenantId, collectionId, failing);
      assert.equal(asked, 1);
      assert.equal(first.find((f) => f.key === "item")?.description, "Item", "the label stands in");
      const again = await ensureFieldContexts(tenantId, collectionId, failing);
      assert.equal(asked, 1, "not asked again within FIELD_CONTEXT_RETRY_MS");
      assert.equal(again.find((f) => f.key === "item")?.description, "Item");
      const [item] = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.fields).where(lib.eq(lib.t.fields.key, "item")));
      assert.equal(item.description, "", "nothing is stored for it");
      // Once the window has passed (here: forgotten), it is asked for again and its line is stored.
      forgetFieldContextFailures();
      const written = await ensureFieldContexts(tenantId, collectionId, async () => "What was bought");
      assert.equal(written.find((f) => f.key === "item")?.description, "What was bought");
    } finally {
      console.warn = warn;
    }
  });
});
