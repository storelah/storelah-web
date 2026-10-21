/**
 * A figure's `only` on the real loaders (src/lib/metrics-data.ts): in a drinks table that logs water and coffee, a
 * water goal, a water streak and a water summary count only water, and the page's filter chips still narrow on top.
 * The regression: an app built with a 2-litre water goal showed 300 ml (15%) after one coffee.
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
  const [{ db, withTenant }, t, drizzle, apps, metrics, format, filters] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/apps"),
    import("@/lib/metrics-data"),
    import("@/lib/format"),
    import("@/lib/page-filters"),
  ]);
  return { db, withTenant, t, ...drizzle, apps, metrics, format, filters };
}

describe("a figure's only counts one kind of entry", { skip }, () => {
  let lib: Awaited<ReturnType<typeof load>>;
  let tenantId: string;
  let slug: string;

  before(async () => {
    lib = await load();
    const { db, withTenant, t, format } = lib;
    const [tenant] = await db.insert(t.tenants).values({ name: "only test" }).returning({ id: t.tenants.id });
    tenantId = tenant.id;
    slug = `drinks-${randomUUID().slice(0, 8)}`;
    const today = format.localToday();
    const at = (daysAgo: number) => `${format.addLocalDays(today, -daysAgo)}T09:00:00+08:00`;
    await withTenant(tenantId, async (tx) => {
      const [app] = await tx.insert(t.apps).values({ tenantId, slug, name: "Drinks", prompt: "water and coffee" }).returning({ id: t.apps.id });
      const [col] = await tx.insert(t.collections).values({ tenantId, appId: app.id, key: "drinks", label: "Drinks", dateFieldKey: "when" }).returning({ id: t.collections.id });
      const choices = [
        { value: "water", label: "Water" },
        { value: "coffee", label: "Coffee" },
      ];
      await tx.insert(t.fields).values([
        { tenantId, collectionId: col.id, key: "when", label: "When", description: "When", type: "datetime", position: 0 },
        { tenantId, collectionId: col.id, key: "amount", label: "Amount", description: "Amount", type: "number", position: 1 },
        { tenantId, collectionId: col.id, key: "type", label: "Type", description: "Type", type: "select", options: { choices }, position: 2 },
      ]);
      await tx.insert(t.records).values(
        [
          { when: at(0), amount: 300, type: "coffee" },
          { when: at(0), amount: 500, type: "water" },
          { when: at(1), amount: 2000, type: "water" },
          { when: at(2), amount: 2500, type: "coffee" },
        ].map((data) => ({ tenantId, collectionId: col.id, data })),
      );
    });
  });

  after(async () => {
    if (!lib) return;
    if (tenantId) await lib.db.delete(lib.t.tenants).where(lib.eq(lib.t.tenants.id, tenantId));
    await lib.db.$client.end();
  });

  const drinks = async () => (await lib.apps.getAppBundle(tenantId, slug))!.collections[0];
  const water = { field: "type", values: ["water"] };
  const goal = { collection: "drinks", aggregate: "sum" as const, field: "amount", period: "today" as const, target: 2000 };

  test("goal: today's water leaves the coffee out", async () => {
    const col = await drinks();
    assert.equal((await lib.metrics.goalData(tenantId, col, goal)).value, 800, "without only, every drink counts");
    assert.equal((await lib.metrics.goalData(tenantId, col, { ...goal, only: water })).value, 500);
  });

  test("streak: 2.5 l of coffee is not a day at the water target", async () => {
    const col = await drinks();
    const { streak } = await lib.metrics.streakData(tenantId, col, { collection: "drinks", field: "amount", min: 2000, only: water });
    assert.equal(streak.best, 1);
    assert.equal(streak.current, 1);
    assert.equal(streak.lastDay, lib.format.addLocalDays(lib.format.localToday(), -1));
  });

  test("summary: only ANDs with the page's chips", async () => {
    const col = await drinks();
    const cfg = { collection: "drinks", label: "Water today", aggregate: "sum" as const, field: "amount", period: "today" as const, only: water };
    assert.deepEqual(await lib.metrics.summaryData(tenantId, col, cfg), { value: 500, previous: null });
    const coffeeChip = lib.filters.parsePageFilters("type:coffee", [col]);
    assert.deepEqual(await lib.metrics.summaryData(tenantId, col, cfg, coffeeChip), { value: 0, previous: null });
  });
});
