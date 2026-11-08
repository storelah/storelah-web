/**
 * Data's rows read on Postgres (GET /api/collections/[id]/rows, src/lib/apps.ts tableRowsPage): a table with a `data` config
 * comes in its order, Spending by its keyset so a spend added while someone scrolls repeats or skips nothing, and `?q=`
 * looks through every row in the words Data shows, with "Added by" only where the table has it. A command says which
 * rows it touched, for the phone's tint. The web's Data page (dataTablePage, and the route's `f`, `period` and `sort`)
 * reads newest added first until a column is picked, narrows by a search, filters and a period together, counts what it
 * shows, and pages any column's order without a row twice; a search on a table the engine computes finds the words its
 * computed columns show.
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
  const [records, query] = await Promise.all([import("@/lib/records"), import("@/lib/data-query")]);
  return { ...client, t, ...drizzle, ...templates, ...setup, ...store, ...apps, ...create, tablePage: records.tablePage, tableCount: records.tableCount, ...query };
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

  test("the web's Data page reads newest added first, Load more goes on in that order, and a column's order replaces it", async () => {
    const spending = await collection("expenses");
    const [app] = await lib.withTenant(tenantId, (tx) => tx.select({ config: lib.t.apps.config }).from(lib.t.apps).where(lib.and(lib.eq(lib.t.apps.tenantId, tenantId), lib.eq(lib.t.apps.slug, slug))));
    const made: string[] = [];
    for (let i = 0; i < 55; i++) {
      const saved = await lib.createRecord(tenantId, spending.id, { item: `Added ${i}`, amount: 1 + i, category: "food", date: `2026-10-${String(1 + (i % 28)).padStart(2, "0")}` }, "form", "person");
      assert.ok(saved?.ok, JSON.stringify(saved));
      made.push(saved.id);
    }
    // Added last, dated the earliest of all: still the top row.
    const old = await lib.createRecord(tenantId, spending.id, { item: "Old receipt", amount: 3, category: "food", date: "2026-01-02" }, "form", "person");
    assert.ok(old?.ok, JSON.stringify(old));
    made.push(old.id);
    const none = lib.parseDataQuery({}, spending);
    const first = await lib.dataTablePage(tenantId, app.config, spending, none);
    assert.equal(first.page.rows[0].id, old.id);
    assert.equal(first.page.rows[1].data.item, "Added 54");
    assert.equal(first.total, 3 + 56);
    assert.ok(first.page.nextCursor);
    // What the page's Load more asks for: the same order, from the cursor.
    const rest = [];
    for (let cursor: string | null = first.page.nextCursor; cursor; ) {
      const page = await lib.tableRowsPage(tenantId, spending, cursor, null, "added", none);
      rest.push(...page.rows);
      cursor = page.nextCursor;
    }
    const all = [...first.page.rows, ...rest];
    assert.equal(new Set(all.map((r) => r.id)).size, 59, "every row once");
    const added = all.map((r) => r.createdAt!);
    assert.deepEqual(added, [...added].sort().reverse(), "newest added first");
    // The phone's Data, with no order asked, keeps the table's own: by date, newest first.
    assert.equal((await lib.tableRowsPage(tenantId, spending, null, null)).rows[0].data.item, "Grab_home");
    // A column picked: the order is its own.
    const byAmount = await lib.dataTablePage(tenantId, app.config, spending, lib.parseDataQuery({ sort: "amount:desc" }, spending));
    assert.equal(byAmount.page.rows[0].data.item, "Roti 100%");
    await lib.withTenant(tenantId, (tx) => tx.delete(lib.t.records).where(lib.and(lib.eq(lib.t.records.tenantId, tenantId), lib.inArray(lib.t.records.id, made))));
  });

  test("a search, filters and a period narrow together, and the count is what's shown", async () => {
    const spending = await collection("expenses");
    const [app] = await lib.withTenant(tenantId, (tx) => tx.select({ config: lib.t.apps.config }).from(lib.t.apps).where(lib.and(lib.eq(lib.t.apps.tenantId, tenantId), lib.eq(lib.t.apps.slug, slug))));
    const food = lib.parseDataQuery({ f: "category:food" }, spending);
    const shown = await lib.dataTablePage(tenantId, app.config, spending, food);
    assert.deepEqual(words(shown.page.rows, "item"), ["Roti 100%", "Nasi lemak"]);
    assert.equal(shown.total, 2);
    // The route's first page under filters says how many match; its later pages don't.
    assert.equal((await lib.tableRowsPage(tenantId, spending, null, null, "added", food)).matched, 2);
    const both = await lib.dataTablePage(tenantId, app.config, spending, lib.parseDataQuery({ f: "category:food", q: "roti" }, spending));
    assert.deepEqual(words(both.page.rows, "item"), ["Roti 100%"]);
    assert.equal(both.total, 1);
    // A range of days on the table's own date, with a filter: only 15 November's food, which there is none of.
    const fifteenth = { from: "2026-11-15", to: "2026-11-16" };
    assert.deepEqual(words((await lib.tablePage(tenantId, spending, lib.fullTableConfig(spending), null, food.filters, undefined, fifteenth)).rows, "item"), []);
    assert.deepEqual(words((await lib.tablePage(tenantId, spending, lib.fullTableConfig(spending), null, undefined, undefined, fifteenth)).rows, "item"), ["Grab_home"]);
    assert.equal(await lib.tableCount(tenantId, spending, { range: fifteenth }), 1);
    assert.equal(await lib.tableCount(tenantId, spending, {}), spending.recordCount ?? 3);
    // Nothing matches: an empty page and a count of none.
    const nothing = await lib.dataTablePage(tenantId, app.config, spending, lib.parseDataQuery({ q: "no such thing", f: "category:food" }, spending));
    assert.deepEqual(nothing.page.rows, []);
    assert.equal(nothing.total, 0);
  });

  test("any column's order pages every row once, ties broken by the entry", async () => {
    const spending = await collection("expenses");
    const made: string[] = [];
    // Many equal amounts and days, so only the tiebreak keeps pages apart.
    for (let i = 0; i < 70; i++) {
      const saved = await lib.createRecord(tenantId, spending.id, { item: `Tie ${i}`, amount: 5 + (i % 3), category: i % 2 ? "food" : "transport", date: `2026-09-${String(1 + (i % 4)).padStart(2, "0")}` }, "form", "person");
      assert.ok(saved?.ok, JSON.stringify(saved));
      made.push(saved.id);
    }
    for (const sort of ["amount:asc", "amount:desc", "date:asc", "date:desc", "category:asc", "item:desc"]) {
      const narrow = lib.parseDataQuery({ sort }, spending);
      const rows = [];
      for (let cursor: string | null = null, first = true; first || cursor; first = false) {
        const page = await lib.tableRowsPage(tenantId, spending, cursor, null, undefined, narrow);
        rows.push(...page.rows);
        cursor = page.nextCursor;
      }
      assert.equal(rows.length, 73, sort);
      assert.equal(new Set(rows.map((r) => r.id)).size, 73, `${sort}: no row twice`);
      const [field, dir] = sort.split(":");
      const values = rows.map((r) => r.data[field] as string | number);
      const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      assert.deepEqual(values, dir === "asc" ? sorted : sorted.reverse(), sort);
    }
    await lib.withTenant(tenantId, (tx) => tx.delete(lib.t.records).where(lib.and(lib.eq(lib.t.records.tenantId, tenantId), lib.inArray(lib.t.records.id, made))));
  });

  test("a When column orders by its day, then its time", () => {
    const data = { sort: [], columns: [{ field: "what" }, { when: { date: "date", time: "time" } }] } as unknown as Parameters<typeof lib.columnOrder>[0];
    assert.deepEqual(lib.columnOrder(data, { field: "date", dir: "asc" }), [
      { by: "date", dir: "asc" },
      { by: "time", dir: "asc" },
    ]);
    assert.deepEqual(lib.columnOrder(data, { field: "what", dir: "desc" }), [{ by: "what", dir: "desc" }]);
  });

  test("a search on a table the engine computes finds the words its computed columns show", async () => {
    const { tableDataOf, tableModel } = await import("@storelah/shared/templates/data-view");
    const [app] = await lib.withTenant(tenantId, (tx) => tx.select({ config: lib.t.apps.config }).from(lib.t.apps).where(lib.and(lib.eq(lib.t.apps.tenantId, tenantId), lib.eq(lib.t.apps.slug, slug))));
    const facts = await lib.loadMoney(tenantId, slug, TODAY);
    const search = (col: Awaited<ReturnType<typeof collection>>, q: string) => lib.dataTablePage(tenantId, app.config, col, lib.parseDataQuery({ q }, col), facts);
    // Plan's From and Until are the engine's: the database's search reads Keep alone and finds no "Ongoing".
    const plan = await collection("plan");
    assert.equal((await lib.tableRowsPage(tenantId, plan, null, "ongoing")).matched, 0);
    const ongoing = await search(plan, "ongoing");
    assert.equal(ongoing.total, 1);
    assert.equal(ongoing.page.rows.length, 1);
    assert.equal(ongoing.page.nextCursor, null, "read whole: one page");
    // Commitments' On ("25th"), as the phone draws it: every row showing it, and only those.
    const commitments = await collection("commitments");
    const all = (await lib.tableRowsPage(tenantId, commitments, null, null)).rows;
    const drawn = tableModel(commitments.fields, { ...tableDataOf(app.config).commitments, sort: [] }, all, facts).rows;
    const on = drawn[0].cells[2];
    assert.ok(on, "the first commitment shows its day");
    const found = await search(commitments, on);
    const showing = drawn.filter((r) => r.cells.some((c) => c.toLowerCase().includes(on.toLowerCase()))).map((r) => r.id);
    assert.deepEqual(found.page.rows.map((r) => r.id).sort(), showing.sort());
    assert.equal(found.total, showing.length);
    // A word no row shows: nothing, and a count of none.
    assert.equal((await search(plan, "no such words")).total, 0);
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
