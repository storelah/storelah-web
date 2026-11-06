/**
 * Data's rows read on Postgres (GET /api/collections/[id]/rows, src/lib/apps.ts tableRowsPage): a table with a `data` config
 * comes in its order, Spending by its keyset so a spend added while someone scrolls repeats or skips nothing, and `?q=`
 * looks through every row in the words Data shows, with "Added by" only where the table has it. A command says which
 * rows it touched, for the phone's tint.
 *
 * Needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts).
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { AINA_ANSWERS, EXPENSES_V2 } from "../../packages/shared/test/expenses-v2";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
if (url) process.env.DATABASE_URL = url;

const TODAY = "2026-11-15";

async function load() {
  const [client, t, drizzle, templates, setup, store, apps, create] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/templates/templates"),
    import("@/lib/templates/setup"),
    import("@/lib/money/store"),
    import("@/lib/apps"),
    import("@/lib/record-create"),
  ]);
  const records = await import("@/lib/records");
  return { ...client, t, ...drizzle, ...templates, ...setup, ...store, ...apps, ...create, tablePage: records.tablePage };
}

describe("Data's rows", { skip }, () => {
  let lib: Awaited<ReturnType<typeof load>>;
  let tenantId = "";
  let slug = "";
  const collection = async (key: string) => {
    const [row] = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.collections).where(lib.and(lib.eq(lib.t.collections.tenantId, tenantId), lib.eq(lib.t.collections.key, key))));
    return (await lib.getCollectionContext(tenantId, row.id))!;
  };
  const words = (rows: { data: Record<string, unknown> }[], key: string) => rows.map((r) => r.data[key]);

  before(async () => {
    lib = await load();
    const [{ id }] = await lib.db.insert(lib.t.tenants).values({ name: "data rows test" }).returning({ id: lib.t.tenants.id });
    tenantId = id;
    // Expenses as one of Storelah's templates, under a test slug: only those set up.
    const { storelahRow } = await import("./fixtures/storelah-row");
    const template = await storelahRow(`test-rows-${randomUUID().slice(0, 8)}`, EXPENSES_V2);
    const made = await lib.setupTemplate(id, template, { answers: AINA_ANSWERS, clientKey: `data-${randomUUID()}` }, { today: TODAY });
    assert.ok(made.ok, JSON.stringify(made));
    slug = made.slug;
    const spending = await collection("expenses");
    for (const data of [
      { item: "Nasi lemak", amount: 8.5, category: "food", date: "2026-11-14" },
      { item: "Grab_home", amount: 14, category: "transport", date: "2026-11-15" },
      { item: "Roti 100%", amount: 1234.5, category: "food", date: "2026-11-14" },
    ]) {
      const saved = await lib.createRecord(tenantId, spending.id, data, "form", "person");
      assert.ok(saved?.ok, JSON.stringify(saved));
    }
  });

  after(async () => {
    if (tenantId) await lib.db.delete(lib.t.tenants).where(lib.eq(lib.t.tenants.id, tenantId));
    await lib.pool.end();
  });

  test("an open table comes by date, then entry, newest first", async () => {
    const page = await lib.tableRowsPage(tenantId, await collection("expenses"), null, null);
    assert.deepEqual(words(page.rows, "item"), ["Grab_home", "Roti 100%", "Nasi lemak"]);
    assert.equal(page.matched, undefined);
  });

  test("a search matches what's shown, in any case, and pages count it", async () => {
    const spending = await collection("expenses");
    const find = async (q: string) => words((await lib.tableRowsPage(tenantId, spending, null, q)).rows, "item");
    assert.deepEqual(await find("NASI"), ["Nasi lemak"]);
    // The amount as shown, the category's label, not its value's case, and the date in words.
    assert.deepEqual(await find("1,234.50"), ["Roti 100%"]);
    assert.deepEqual(await find("Transport"), ["Grab_home"]);
    assert.deepEqual(await find("14 Nov 2026"), ["Roti 100%", "Nasi lemak"]);
    // What LIKE would read as wildcards is only itself here.
    assert.deepEqual(await find("100%"), ["Roti 100%"]);
    assert.deepEqual(await find("_"), ["Grab_home"]);
    assert.deepEqual(await find("no such thing"), []);
    assert.equal((await lib.tableRowsPage(tenantId, spending, null, "14 Nov 2026")).matched, 2);
    assert.equal((await lib.tableRowsPage(tenantId, spending, null, "   ")).matched, undefined);
    // Spending has no "Added by" column, so its word isn't there to find.
    assert.deepEqual(await find("you"), []);
  });

  test("Added by is found where the table has it", async () => {
    const income = await collection("income");
    assert.deepEqual(words((await lib.tableRowsPage(tenantId, income, null, "app")).rows, "source"), ["Salary"]);
    assert.deepEqual((await lib.tableRowsPage(tenantId, income, null, "you")).rows, []);
  });

  test("Commitments come by entry, and Plan by From", async () => {
    const commitments = await lib.tableRowsPage(tenantId, await collection("commitments"), null, null);
    const seqs = commitments.rows.map((r) => r.seq);
    assert.deepEqual(seqs, [...seqs].sort((a, b) => b - a));
    const plan = await lib.tableRowsPage(tenantId, await collection("plan"), null, null);
    assert.equal(plan.rows.length, 1);
  });

  test("My data's first page of Commitments is in the order Load more goes on in, past 50 rows", async () => {
    const col = await collection("commitments");
    await lib.withTenant(tenantId, (tx) =>
      tx.insert(lib.t.records).values(
        Array.from({ length: 60 }, (_, i) => ({
          tenantId,
          collectionId: col.id,
          source: "app",
          data: { what: `Row ${i}`, amount: 10, day: "1", from: `2026-${String((i % 9) + 1).padStart(2, "0")}-25` },
        })),
      ),
      { actor: "app" },
    );
    const [app] = await lib.withTenant(tenantId, (tx) => tx.select({ config: lib.t.apps.config }).from(lib.t.apps).where(lib.and(lib.eq(lib.t.apps.tenantId, tenantId), lib.eq(lib.t.apps.slug, slug))));
    // What the web's My data draws first, then what its Load more reads.
    const first = await lib.tablePage(tenantId, col, lib.myDataConfig(app.config, col));
    assert.ok(first.nextCursor);
    const next = await lib.tableRowsPage(tenantId, col, first.nextCursor, null);
    const ids = [...first.rows, ...next.rows].map((r) => r.id);
    assert.equal(new Set(ids).size, ids.length, "no row twice");
    assert.equal(ids.length, 66);
    const seqs = [...first.rows, ...next.rows].map((r) => r.seq);
    assert.deepEqual(seqs, [...seqs].sort((a, b) => b - a));
    await lib.withTenant(tenantId, (tx) => tx.delete(lib.t.records).where(lib.and(lib.eq(lib.t.records.tenantId, tenantId), lib.eq(lib.t.records.collectionId, col.id), lib.like(lib.sql`${lib.t.records.data}->>'what'`, "Row %"))), { actor: "app" });
  });

  test("Spending pages by its keyset: a spend added between two pages repeats or skips nothing", async () => {
    const spending = await collection("expenses");
    const made: string[] = [];
    const spend = async (item: string, date: string) => {
      const saved = await lib.createRecord(tenantId, spending.id, { item, amount: 1, category: "food", date }, "form", "person");
      assert.ok(saved?.ok, JSON.stringify(saved));
      made.push(saved.id);
      return saved.id;
    };
    for (let i = 0; i < 60; i++) await spend(`Spend ${i}`, `2026-10-${String(1 + (i % 28)).padStart(2, "0")}`);
    const first = await lib.tableRowsPage(tenantId, spending, null, null);
    assert.ok(first.nextCursor);
    // A kopi said today lands at the top while the next page is on its way: by offset, the first page's last row would
    // come again.
    const late = await spend("Late kopi", TODAY);
    const rest = [];
    for (let cursor: string | null = first.nextCursor; cursor; ) {
      const page = await lib.tableRowsPage(tenantId, spending, cursor, null);
      rest.push(...page.rows);
      cursor = page.nextCursor;
    }
    const ids = [...first.rows, ...rest].map((r) => r.id);
    assert.equal(new Set(ids).size, ids.length, "no row twice");
    assert.equal(ids.length, 63, "every row that was there, once: the 3 from before and the 60");
    assert.ok(!ids.includes(late), "the late one is for the next look from the top");
    await lib.withTenant(tenantId, (tx) => tx.delete(lib.t.records).where(lib.and(lib.eq(lib.t.records.tenantId, tenantId), lib.inArray(lib.t.records.id, made))));
  });

  test("a command says which rows it touched", async () => {
    const facts = (await lib.loadMoney(tenantId, slug, TODAY))!;
    const row = facts.moneyIn[0];
    const done = await lib.runCommand(tenantId, slug, { kind: "differentAmount", rowId: row.id, got: 310_000, what: "Unpaid leave" }, "person", TODAY);
    assert.ok(done?.ok && done.changed, JSON.stringify(done));
    assert.equal(done.rows.length, 1);
    const again = await lib.runCommand(tenantId, slug, { kind: "differentAmount", rowId: row.id, got: 310_000, what: "Unpaid leave" }, "person", TODAY);
    assert.ok(again?.ok && !again.changed);
    assert.deepEqual(again.rows, []);
  });
});
