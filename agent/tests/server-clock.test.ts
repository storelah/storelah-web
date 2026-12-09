/**
 * The server's one clock (src/lib/money/clock.ts) and Aina's sample (scripts/seed-expenses-sample.ts):
 *  - `MONEY_TODAY` pins the day outside production and is refused in production, by the boot check and by every read;
 *  - the sample, set up through setup from the published template and run up to 15 November, says what the prototype says
 *    (README "Daily spending": keep RM 254, spend RM 1,016 or RM 33 a day, RM 796.50 before today and the board's RM 9.50
 *    today, RM 22 a day left).
 *
 * The sample needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { localToday } from "@storelah/shared/format";
import { moneyTodayRefusal, serverToday } from "@/lib/money/clock";

test("MONEY_TODAY pins the day outside production", () => {
  assert.equal(serverToday({ MONEY_TODAY: "2026-11-15", NODE_ENV: "development" }), "2026-11-15");
  assert.equal(serverToday({ NODE_ENV: "production" }), localToday());
  assert.equal(serverToday({}), localToday());
  assert.equal(moneyTodayRefusal({ MONEY_TODAY: "" , NODE_ENV: "production" }), null);
});

test("MONEY_TODAY is refused in production, and a day it can't be is refused anywhere", () => {
  assert.match(moneyTodayRefusal({ MONEY_TODAY: "2026-11-15", NODE_ENV: "production" }) ?? "", /set in production/);
  assert.throws(() => serverToday({ MONEY_TODAY: "2026-11-15", NODE_ENV: "production" }), /set in production/);
  assert.match(moneyTodayRefusal({ MONEY_TODAY: "15/11/2026" }) ?? "", /YYYY-MM-DD/);
  assert.match(moneyTodayRefusal({ MONEY_TODAY: "2026-02-30" }) ?? "", /YYYY-MM-DD/);
});

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
if (url) process.env.DATABASE_URL = url;

describe("Aina's sample", { skip }, () => {
  let lib: Awaited<ReturnType<typeof load>>;
  let tenantId: string;
  async function load() {
    const [client, t, drizzle, sample, store, values] = await Promise.all([
      import("@/lib/db/client"),
      import("@/lib/db/schema"),
      import("drizzle-orm"),
      import("../../scripts/seed-expenses-sample"),
      import("@/lib/money/store"),
      import("@storelah/shared/money/values"),
    ]);
    return { ...client, t, ...drizzle, ...sample, ...store, values };
  }

  before(async () => {
    lib = await load();
    const [{ id }] = await lib.db.insert(lib.t.tenants).values({ name: "expenses sample" }).returning({ id: lib.t.tenants.id });
    tenantId = id;
  });
  after(async () => {
    await lib.db.delete(lib.t.tenants).where(lib.eq(lib.t.tenants.id, tenantId));
    await lib.pool.end();
  });

  test("set up from the published template and run to 15 November, it says what the prototype says", async () => {
    const made = await lib.seedExpensesSample(tenantId, "2026-11-15");
    assert.equal(made.existed, false);
    // The real slug: only setup builds Expenses now, so no other app has it first.
    assert.equal(made.slug, "finance");
    const again = await lib.seedExpensesSample(tenantId, "2026-11-15");
    assert.deepEqual(again, { slug: made.slug, existed: true });

    const drafts = await lib.withTenant(tenantId, (tx) => tx.select({ status: lib.t.templates.status }).from(lib.t.templates).where(lib.eq(lib.t.templates.tenantId, tenantId)));
    assert.deepEqual(drafts, [], "no draft of its own");
    const [app] = await lib.withTenant(tenantId, (tx) => tx.select({ template: lib.t.apps.templateSlug, name: lib.t.apps.name }).from(lib.t.apps).where(lib.eq(lib.t.apps.tenantId, tenantId)));
    assert.deepEqual(app, { template: "personal-finance", name: "Expenses" });

    const facts = await lib.loadMoney(tenantId, made.slug, "2026-11-15");
    assert.ok(facts);
    assert.deepEqual(
      facts.moneyIn.filter((r) => r.what === "Salary").map((r) => r.date),
      ["2026-06-25", "2026-07-25", "2026-08-25", "2026-09-25", "2026-10-25"],
    );
    const now = lib.values.today(facts);
    const rm = (sen: number) => Math.round(sen / 100);
    assert.deepEqual(
      { firstMonth: now.firstMonth, keep: rm(now.keepAmount), free: rm(now.free), perDay: rm(now.perDay), spent: rm(now.spentBefore), limit: rm(now.limit), cutDown: now.cutDown },
      { firstMonth: false, keep: 254, free: 1016, perDay: 33, spent: 797, limit: 22, cutDown: true },
    );
    // The README's worked figures: Kept Jul 330, Aug 210, Sep 630, Oct 300, and RM 2,030 of commitments now.
    assert.deepEqual([0, 1, 2, 3].map((pm) => rm(lib.values.payMonth(facts, pm).kept)), [330, 210, 630, 300]);
    assert.equal(rm(lib.values.payMonth(facts, 4).commitments), 2030);
    // A past month's ring is the prototype's: its categories, in whole ringgit (board v127 round 97: Groceries and
    // Personal care out of Food and Shopping, the month's total unchanged).
    const rows = await lib.withTenant(tenantId, (tx) =>
      tx
        .select({ data: lib.t.records.data })
        .from(lib.t.records)
        .innerJoin(lib.t.collections, lib.eq(lib.t.collections.id, lib.t.records.collectionId))
        .innerJoin(lib.t.apps, lib.eq(lib.t.apps.id, lib.t.collections.appId))
        .where(lib.and(lib.eq(lib.t.apps.tenantId, tenantId), lib.eq(lib.t.apps.slug, made.slug), lib.eq(lib.t.collections.key, "expenses"))),
    );
    const july: Record<string, number> = {};
    for (const { data } of rows) {
      if (String(data.date) >= "2026-06-25" && String(data.date) <= "2026-07-24") july[String(data.category)] = (july[String(data.category)] ?? 0) + Math.round(Number(data.amount) * 100);
    }
    assert.deepEqual(july, {
      food: 43_000,
      transport: 22_000,
      shopping: 19_500,
      fun: 11_000,
      groceries: 9_000,
      personal_care: 3_500,
      health: 4_000,
    });
    const spay = facts.commitments.find((c) => c.what === "SPayLater");
    assert.deepEqual([spay?.amount, spay?.day, spay?.from, spay?.until], [18_000, 11, "2026-10-25", "2027-01-31"]);
  });
});
