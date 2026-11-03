/**
 * Capture misses: a person changing an entry a capture saved, soon after (the admin users page's "Misses").
 *  - The rules, pure (src/lib/record-edits.ts, src/lib/admin/misses-shape.ts): which fields a change counts (by key
 *    and type, never their values), only captured entries within the log horizon are logged, each entry is one miss
 *    however often it changes, a wider window never counts fewer, a shared workspace counts once in the totals, and
 *    the rate's edge cases.
 *  - Against Postgres (changeRecord, src/lib/record-change.ts, and missesByTenant, src/lib/admin/misses.ts): a person's
 *    change to a voice entry is logged with its changed fields; a form entry, an unchanged value and a change with no
 *    editor (an AI client over /mcp) are not; only the tick intent makes a change a tick; two corrections to one entry
 *    are one miss; entries captured before the log began count nowhere. Skipped unless
 *    TEST_DATABASE_URL is set (see tenant-isolation.test.ts).
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { countMisses, missRate, MISS_WINDOWS, totalMisses } from "@/lib/admin/misses-shape";
import { editChanges, EDIT_LOG_HORIZON_MS, logsEdit } from "@/lib/record-edits";

const MIN = 60 * 1000;
const FIELDS = [
  { key: "what", type: "text" },
  { key: "amount", type: "currency" },
  { key: "done", type: "boolean" },
  { key: "done_at", type: "datetime" },
];

describe("record edits (pure)", () => {
  test("only the named fields whose value moved count, in the table's order", () => {
    const before = { what: "Kopi", amount: 4.5, done: false };
    const after = { what: "Kopi ais", amount: 4.5, done: false, done_at: "x" };
    // Only the key and type: the log never holds what the entry said.
    assert.deepEqual(editChanges(FIELDS, ["amount", "what"], before, after), [{ key: "what", type: "text" }]);
    assert.deepEqual(editChanges(FIELDS, ["amount"], before, after), []);
    // A value cleared is a change too.
    assert.deepEqual(editChanges(FIELDS, ["amount"], before, { what: "Kopi" }), [{ key: "amount", type: "currency" }]);
    assert.deepEqual(editChanges(FIELDS, ["done"], before, { ...before, done: true }), [{ key: "done", type: "boolean" }]);
  });

  test("only captured entries, within the horizon of being saved, are logged", () => {
    const now = new Date("2026-10-23T12:00:00Z");
    const ago = (ms: number) => new Date(now.getTime() - ms);
    assert.equal(logsEdit("voice", ago(MIN), now), true);
    assert.equal(logsEdit("text", ago(EDIT_LOG_HORIZON_MS), now), true);
    assert.equal(logsEdit("voice", ago(EDIT_LOG_HORIZON_MS + 1), now), false);
    assert.equal(logsEdit("form", ago(MIN), now), false);
    assert.equal(logsEdit("mcp", ago(MIN), now), false);
  });
});

describe("misses (pure)", () => {
  test("no window is wider than what is logged, and they run narrowest first", () => {
    for (const w of MISS_WINDOWS) assert.ok(w.ms <= EDIT_LOG_HORIZON_MS, w.key);
    assert.deepEqual(MISS_WINDOWS.map((w) => w.ms), [...MISS_WINDOWS.map((w) => w.ms)].sort((a, b) => a - b));
  });

  test("an entry is a miss in every window its first correction falls in", () => {
    const out = countMisses(
      [
        { tenantId: "a", firstGapMs: 2 * MIN },
        { tenantId: "a", firstGapMs: 10 * MIN },
        { tenantId: "a", firstGapMs: 5 * MIN }, // on the boundary: inside
        { tenantId: "b", firstGapMs: 3 * 60 * MIN },
      ],
      new Map([["a", 40], ["b", 10], ["c", 7]]),
    );
    assert.deepEqual(out.get("a"), { captured: 40, misses: { "5m": 2, "30m": 3, "24h": 3 } });
    assert.deepEqual(out.get("b"), { captured: 10, misses: { "5m": 0, "30m": 0, "24h": 1 } });
    // Captured with nothing changed: zero misses, still listed (its rate is 0%, not unknown).
    assert.deepEqual(out.get("c"), { captured: 7, misses: { "5m": 0, "30m": 0, "24h": 0 } });
    assert.deepEqual(totalMisses(out.entries()), { captured: 57, misses: { "5m": 2, "30m": 3, "24h": 4 } });
  });

  test("a workspace two users share counts once in the totals", () => {
    const a = { captured: 40, misses: { "5m": 2, "30m": 3, "24h": 3 } };
    const b = { captured: 10, misses: { "5m": 0, "30m": 0, "24h": 1 } };
    assert.deepEqual(totalMisses([["a", a], ["a", a], ["b", b]]), { captured: 50, misses: { "5m": 2, "30m": 3, "24h": 4 } });
  });

  test("the rate is a share of captured entries, unknown with none", () => {
    assert.equal(missRate(3, 40), 0.075);
    assert.equal(missRate(0, 0), null);
    // Entries deleted since leave more misses than captured rows: capped at all of them.
    assert.equal(missRate(5, 4), 1);
  });
});

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

describe("misses (Postgres)", { skip }, () => {
  let lib: Awaited<ReturnType<typeof load>>;
  let tenantId: string;
  let collectionId: string;

  async function load() {
    const [{ db, withTenant }, t, drizzle, change, misses] = await Promise.all([
      import("@/lib/db/client"),
      import("@/lib/db/schema"),
      import("drizzle-orm"),
      import("@/lib/record-change"),
      import("@/lib/admin/misses"),
    ]);
    return { db, withTenant, t, ...drizzle, ...change, ...misses };
  }

  async function entry(source: string, data: Record<string, unknown>, createdAt?: Date): Promise<string> {
    const { withTenant, t } = lib;
    return withTenant(tenantId, async (tx) => {
      const [r] = await tx.insert(t.records).values({ tenantId, collectionId, source, data, createdAt }).returning({ id: t.records.id });
      return r.id;
    });
  }

  const edits = (recordId: string) => {
    const { db, t, eq } = lib;
    return db.select().from(t.recordEdits).where(eq(t.recordEdits.recordId, recordId));
  };

  before(async () => {
    lib = await load();
    const { db, withTenant, t } = lib;
    const [tenant] = await db.insert(t.tenants).values({ name: "capture misses" }).returning({ id: t.tenants.id });
    tenantId = tenant.id;
    collectionId = await withTenant(tenantId, async (tx) => {
      const [app] = await tx.insert(t.apps).values({ tenantId, name: "Spend", slug: "spend", prompt: "test" }).returning({ id: t.apps.id });
      const [col] = await tx.insert(t.collections).values({ tenantId, appId: app.id, key: "expenses", label: "Expenses" }).returning({ id: t.collections.id });
      await tx.insert(t.fields).values([
        { tenantId, collectionId: col.id, key: "what", label: "What", type: "text", description: "What it was", position: 0 },
        { tenantId, collectionId: col.id, key: "amount", label: "Amount", type: "number", description: "How much", position: 1 },
        { tenantId, collectionId: col.id, key: "paid", label: "Paid", type: "boolean", description: "Whether it is paid", position: 2 },
      ]);
      return col.id;
    });
  });

  after(async () => {
    const { db, t, eq } = lib;
    await db.delete(t.tenants).where(eq(t.tenants.id, tenantId));
  });

  test("a person's change to a captured entry is logged with what moved; others are not", async () => {
    const { changeRecord } = lib;
    const voice = await entry("voice", { what: "Kopi", amount: 4.5 });
    assert.deepEqual(await changeRecord(tenantId, voice, { amount: 5.5, what: "Kopi" }, "person", { userId: "u1" }), { ok: true, id: voice });
    const [logged, ...rest] = await edits(voice);
    assert.equal(rest.length, 0);
    assert.equal(logged.userId, "u1");
    assert.equal(logged.source, "voice");
    assert.equal(logged.tick, false);
    assert.deepEqual(logged.changes, [{ key: "amount", type: "number" }]);

    const form = await entry("form", { what: "Kopi", amount: 4.5 });
    await changeRecord(tenantId, form, { amount: 6 }, "person", { userId: "u1" });
    assert.equal((await edits(form)).length, 0, "a hand-made entry");

    const byAi = await entry("text", { what: "Kopi", amount: 4.5 });
    await changeRecord(tenantId, byAi, { amount: 6 }, "claude");
    assert.equal((await edits(byAi)).length, 0, "no editor: an AI client's change");

    const same = await entry("voice", { what: "Kopi", amount: 4.5 });
    await changeRecord(tenantId, same, { amount: 4.5 }, "person", { userId: "u1" });
    assert.equal((await edits(same)).length, 0, "nothing moved");

    // A done switch flipped in the record sheet is a correction; the same change sent as a tick is not.
    const flipped = await entry("voice", { what: "Rent", amount: 900 });
    await changeRecord(tenantId, flipped, { paid: true }, "person", { userId: "u1" });
    assert.equal((await edits(flipped))[0]?.tick, false, "no intent");
    const ticked = await entry("voice", { what: "Rent", amount: 900 });
    await changeRecord(tenantId, ticked, { paid: true }, "person", { userId: "u1", intent: "tick" });
    assert.equal((await edits(ticked))[0]?.tick, true, "tick intent");

    // A status quick-set moves a choice, not a done flag: only the tick intent keeps it out of the misses.
    const quickSet = await entry("voice", { what: "Phone bill", amount: 80 });
    await changeRecord(tenantId, quickSet, { what: "Phone bill (paid)" }, "person", { userId: "u1", intent: "tick" });
    assert.equal((await edits(quickSet))[0]?.tick, true, "tick intent");
  });

  test("an entry corrected twice is one miss; a tick is none", async () => {
    const { changeRecord, missesByTenant } = lib;
    const before = (await missesByTenant(tenantId)).get(tenantId)!;
    const twice = await entry("voice", { what: "Teh", amount: 3 });
    await changeRecord(tenantId, twice, { amount: 3.5 }, "person", { userId: "u1" });
    await changeRecord(tenantId, twice, { what: "Teh tarik" }, "person", { userId: "u1" });
    const tick = await entry("voice", { what: "Water bill", amount: 30 });
    await changeRecord(tenantId, tick, { paid: true }, "person", { userId: "u1", intent: "tick" });
    // Captured long before the log began: neither a miss nor in the rate's denominator.
    await entry("voice", { what: "Old", amount: 1 }, new Date("2000-01-01T00:00:00Z"));
    const now = (await missesByTenant(tenantId)).get(tenantId)!;
    for (const w of MISS_WINDOWS) assert.equal(now.misses[w.key] - before.misses[w.key], 1, w.key);
    assert.equal(now.captured - before.captured, 2);
  });
});
