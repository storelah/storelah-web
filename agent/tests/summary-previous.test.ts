/**
 * A summary card's "vs last month" on the real loader (src/lib/metrics-data.ts summaryData): the previous figure is
 * last month up to the same day, not the whole of last month. The regression: on 19 Oct the Money app's "Spent this
 * month" set 1 to 19 Oct (RM 1072) against all of September (RM 1348) and showed a green "down 20%", when 1 to 19 Sep
 * was RM 704 and spending was up about half.
 *
 * Needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts).
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

async function load() {
  const [{ db, withTenant }, t, drizzle, apps, metrics, format, shape] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/apps"),
    import("@/lib/metrics-data"),
    import("@/lib/format"),
    import("@/lib/records-shape"),
  ]);
  return { db, withTenant, t, ...drizzle, apps, metrics, format, shape };
}

describe("a summary's previous figure stops at the same day of last month", { skip }, () => {
  let lib: Awaited<ReturnType<typeof load>>;
  let tenantId: string;
  let slug: string;

  before(async () => {
    lib = await load();
    const { db, withTenant, t, format, shape } = lib;
    const [tenant] = await db.insert(t.tenants).values({ name: "summary previous test" }).returning({ id: t.tenants.id });
    tenantId = tenant.id;
    slug = `money-${randomUUID().slice(0, 8)}`;
    const today = format.localToday();
    const last = shape.periodRange("month", -1, today)!;
    const cut = shape.previousPeriodToDate("month", today)!;
    const rows = [
      { date: today, amount: 50 },
      { date: last.from, amount: 100 },
      // Later in last month than today is in this one: part of last month, not of last month so far. On the last
      // days of a month whose previous one is shorter there is no such day, and all of last month counts.
      ...(cut.to < last.to ? [{ date: cut.to, amount: 1000 }] : []),
    ];
    await withTenant(tenantId, async (tx) => {
      const [app] = await tx.insert(t.apps).values({ tenantId, slug, name: "Money", prompt: "expenses" }).returning({ id: t.apps.id });
      const [col] = await tx.insert(t.collections).values({ tenantId, appId: app.id, key: "expenses", label: "Expenses", dateFieldKey: "date" }).returning({ id: t.collections.id });
      await tx.insert(t.fields).values([
        { tenantId, collectionId: col.id, key: "date", label: "Date", description: "Date", type: "date", position: 0 },
        { tenantId, collectionId: col.id, key: "amount", label: "Amount", description: "Amount", type: "number", position: 1 },
      ]);
      await tx.insert(t.records).values(rows.map((data) => ({ tenantId, collectionId: col.id, data })));
    });
  });

  after(async () => {
    if (!lib) return;
    if (tenantId) await lib.db.delete(lib.t.tenants).where(lib.eq(lib.t.tenants.id, tenantId));
    await lib.db.$client.end();
  });

  test("Spent this month vs last month", async () => {
    const col = (await lib.apps.getAppBundle(tenantId, slug))!.collections[0];
    const cfg = { collection: "expenses", label: "Spent this month", aggregate: "sum" as const, field: "amount", period: "month" as const, compare: "previous" as const, goodDirection: "down" as const };
    assert.deepEqual(await lib.metrics.summaryData(tenantId, col, cfg), { value: 50, previous: 100 });
  });
});
