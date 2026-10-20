/**
 * Memory and calibration against a real, migrated Postgres (pg_trgm from drizzle/0004): the person's similar past
 * captures with where they went and whether they confirmed them, the newest rows per table, another person's data never
 * reached, and the calibration counts read from capture history.
 *
 * Skipped unless TEST_DATABASE_URL is set (a throwaway database; see tenant-isolation.test.ts). Creates two workspaces
 * and deletes them when it ends.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
if (url) process.env.DATABASE_URL = url;

async function load() {
  const [{ db, withTenant }, t, drizzle, memory, calibration] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/ingest/memory"),
    import("@/lib/ingest/calibration"),
  ]);
  return { db, withTenant, t, ...drizzle, memory, calibration };
}
type Lib = Awaited<ReturnType<typeof load>>;

describe("memory and calibration read the person's own history", { skip }, () => {
  let lib: Lib;
  const tenants: string[] = [];
  let tenantId = "";
  let other = "";
  let visits = "";
  let orders = "";

  async function workspace(name: string) {
    const [row] = await lib.db.insert(lib.t.tenants).values({ name: `decide-memory ${name}` }).returning({ id: lib.t.tenants.id });
    tenants.push(row.id);
    return row.id;
  }

  before(async () => {
    lib = await load();
    const { withTenant, t } = lib;
    tenantId = await workspace("a");
    other = await workspace("b");
    await withTenant(tenantId, async (tx) => {
      const [a] = await tx.insert(t.apps).values({ tenantId, slug: `vet-${tenantId.slice(0, 8)}`, name: "Vet", prompt: "pets" }).returning({ id: t.apps.id });
      const [c1] = await tx.insert(t.collections).values({ tenantId, appId: a.id, key: "visits", label: "Visits" }).returning({ id: t.collections.id });
      const [c2] = await tx.insert(t.collections).values({ tenantId, appId: a.id, key: "orders", label: "Orders", position: 1 }).returning({ id: t.collections.id });
      visits = c1.id;
      orders = c2.id;
      for (const data of [{ pet: "Rex", cost: 40 }, { pet: "Mia", cost: 55 }, { pet: "Bo", cost: 70 }]) {
        await tx.insert(t.records).values({ tenantId, collectionId: visits, data });
      }
      await tx.insert(t.records).values({ tenantId, collectionId: orders, data: { item: "kibble" } });
      const cap = (transcript: string, status: string, collectionId: string | null, decision: Record<string, unknown>, confidence: number) =>
        tx.insert(t.captures).values({ tenantId, kind: "text", transcript, status: status as never, collectionId, decision, confidence, entries: [{ pet: transcript.split(" ")[0] }] });
      await cap("Rex checkup forty", "saved", visits, { target: { collectionId: visits }, rawConfidence: 0.85 }, 0.85);
      await cap("Rex checkup fifty five", "confirmed", visits, { suggestions: [{ collectionId: visits }], settled: { collectionId: visits, via: "built" }, rawConfidence: 0.45 }, 0.45);
      await cap("Rex checkup sixty", "confirmed", orders, { suggestions: [{ collectionId: visits }], settled: { collectionId: orders, via: "built" }, rawConfidence: 0.42 }, 0.42);
      await cap("kibble two bags", "discarded", null, { suggestions: [{ collectionId: orders }], rawConfidence: 0.3 }, 0.3);
      await cap("Rex checkup again", "failed", null, {}, 0);
      // Held for a reason other than where it goes, then thrown away: the entry was unwanted, the table was not wrong.
      await cap("how much was the last checkup", "discarded", visits, { suggestions: [{ collectionId: visits }], rescued: { asksWithoutValue: true }, rawConfidence: 0.9 }, 0.9);
      await cap("forty", "discarded", visits, { suggestions: [{ collectionId: visits }], rescued: { noSubject: true }, rawConfidence: 0.91 }, 0.91);
      await cap("Rex checkup 4050", "discarded", visits, { target: { collectionId: visits }, decimalsRecovered: [{ field: "cost", from: 4050, to: 40.5 }], rawConfidence: 0.93 }, 0.93);
      await cap("Rex checkup details", "discarded", visits, { target: { collectionId: visits }, unfilled: "nothing_found", rawConfidence: 0.94 }, 0.94);
      await cap("Rex checkup 40 and 2", "discarded", visits, { target: { collectionId: visits }, numberCheck: { kinds: ["unsaid"], held: true, still: ["unsaid"] }, rawConfidence: 0.97 }, 0.97);
      await cap("Rex checkup forty and a half", "discarded", visits, { target: { collectionId: visits }, extractFailed: true, extractPath: "fast-fallback", rawConfidence: 0.96 }, 0.96);
      await cap("Rex checkup 40 and 3", "discarded", orders, { suggestions: [{ collectionId: orders }], numberCheck: { kinds: ["unsaid"], held: false }, rawConfidence: 0.15 }, 0.15);
      // Held because the habits doubt the table: thrown away, that table was wrong.
      await cap("Bo 300", "discarded", visits, { suggestions: [{ collectionId: visits }], rescued: { thinEntry: true }, rawConfidence: 0.75 }, 0.75);
      await cap("unrelated words entirely", "saved", orders, { target: { collectionId: orders }, rawConfidence: 0.95 }, 0.95);
    });
    await withTenant(other, async (tx) => {
      const [a] = await tx.insert(t.apps).values({ tenantId: other, slug: `x-${other.slice(0, 8)}`, name: "X", prompt: "x" }).returning({ id: t.apps.id });
      const [c] = await tx.insert(t.collections).values({ tenantId: other, appId: a.id, key: "x", label: "X" }).returning({ id: t.collections.id });
      await tx.insert(t.captures).values({ tenantId: other, kind: "text", transcript: "Rex checkup forty", status: "saved", collectionId: c.id, decision: { target: { collectionId: c.id } } });
    });
  });

  after(async () => {
    if (tenants.length) await lib.db.delete(lib.t.tenants).where(lib.inArray(lib.t.tenants.id, tenants));
    await lib.db.$client.end();
  });

  test("similar past entries: most similar first, saved and confirmed only, confirmed ones strong, own tenant only", async () => {
    const found = await lib.memory.similarEntries(tenantId, "Rex checkup forty five");
    assert.ok(found.length >= 2, JSON.stringify(found));
    assert.ok(found.every((e) => e.collectionId === visits || e.collectionId === orders));
    assert.ok(!found.some((e) => e.transcript === "Rex checkup again"), "a failed capture is no memory");
    for (let i = 1; i < found.length; i++) assert.ok(found[i - 1].similarity >= found[i].similarity);
    const confirmed = found.find((e) => e.transcript === "Rex checkup fifty five");
    assert.equal(confirmed?.strong, true);
    assert.equal(found.find((e) => e.transcript === "Rex checkup forty")?.strong, false);
    assert.deepEqual(confirmed?.values, [{ pet: "Rex" }]);
    assert.ok(!found.some((e) => e.transcript === "unrelated words entirely"));
    assert.deepEqual(await lib.memory.similarEntries(tenantId, "   "), []);
  });

  test("recent rows: the newest rows of each table, newest first", async () => {
    const rows = await lib.memory.recentRows(tenantId, [visits, orders], 2);
    assert.deepEqual(rows.get(visits), [{ pet: "Bo", cost: 70 }, { pet: "Mia", cost: 55 }]);
    assert.deepEqual(rows.get(orders), [{ item: "kibble" }]);
    assert.equal((await lib.memory.recentRows(other, [visits], 2)).size, 0, "another tenant's table reads as empty");
  });

  test("habits: saved and confirmed captures with their tables, and each table's short text values, own tenant only", async () => {
    const src = await lib.memory.loadHabitSource(tenantId);
    const said = src.past.map((p) => p.transcript).sort();
    assert.deepEqual(said, ["Rex checkup fifty five", "Rex checkup forty", "Rex checkup sixty", "unrelated words entirely"]);
    assert.equal(src.past.find((p) => p.transcript === "Rex checkup fifty five")?.strong, true);
    assert.equal(src.past.find((p) => p.transcript === "Rex checkup sixty")?.collectionId, orders);
    assert.deepEqual([...(src.texts.get(visits) ?? [])].sort(), ["Bo", "Mia", "Rex"]);
    assert.deepEqual(src.texts.get(orders), ["kibble"]);
    const theirs = await lib.memory.loadHabitSource(other);
    assert.ok(theirs.past.every((p) => p.collectionId !== visits && p.collectionId !== orders));
    assert.equal(theirs.texts.get(visits), undefined, "another tenant's tables are not read");
  });

  test("calibration: confirmed into the held table = right, another table or discarded = wrong, auto-saved not counted", async () => {
    const table = await lib.calibration.loadCalibration(tenantId);
    const at = (raw: number) => lib.calibration.bucketOf(raw);
    assert.equal(table.n[at(0.85)], 0, "an automatic save is no evidence either way");
    assert.equal(table.n[at(0.95)], 0, "an automatic save is no evidence either way");
    assert.equal(table.n[at(0.45)], 2, "0.45 and 0.42 share a bucket");
    assert.equal(table.right[at(0.45)], 1, "the correction into another table is wrong");
    assert.equal(table.n[at(0.3)], 1);
    assert.equal(table.right[at(0.3)], 0, "a discarded hold is wrong");
    assert.equal(table.n[at(0.75)], 1, "a discarded thin entry was held for its table");
    assert.equal(table.right[at(0.75)], 0);
    assert.equal(table.n[at(0.9)], 0, "a discarded question, entry naming nothing, two-way number, number-check hold, failed-EXTRACT hold or unfilled hold says nothing of routing");
    assert.equal(table.n[at(0.15)], 1, "a number check that passed on the second reading did not hold it: the discard counts");
    assert.equal(table.right[at(0.15)], 0);
    assert.equal(table.n.reduce((a, b) => a + b, 0), 5, "the failed and the saved captures are not counted");
  });

  test("a failed lookup logs a code, never the query's bound transcript or tenant id", async () => {
    const said = "Oh Seung Min owes forty for the private checkup";
    const lines: string[] = [];
    const warn = console.warn;
    console.warn = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
    try {
      // Not a uuid: the query fails in Postgres (22P02) with the transcript among its bound values.
      assert.deepEqual(await lib.memory.similarEntries("not-a-tenant-id", said), []);
    } finally {
      console.warn = warn;
    }
    assert.equal(lines.length, 1);
    assert.match(lines[0], /similar-entry lookup unavailable, continuing without memory: \w+:22P02$/);
    assert.ok(!lines[0].includes("Seung Min") && !lines[0].includes("not-a-tenant-id"), lines[0]);
  });
});
