/**
 * The phone's once-per-account moments (round 93; src/lib/seen-once.ts): the first-open tour (POST /api/me/tour) and
 * the "Set up Expenses" popup (POST /api/me/expenses-offer). Each is recorded on the user once, the first time kept on
 * a retry, the other moment and another user untouched. GET /api/me (src/lib/me.ts) reports each as an ISO string, null
 * before (so an existing account is shown it once), and the body still matches MeResponse.
 *
 * The database part needs a real, migrated Postgres (migrations 0020 and 0021 add auth_users.tour_seen_at and
 * expenses_offered_at), so it is skipped unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts for how to start
 * one).
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Value } from "@sinclair/typebox/value";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

describe("GET /api/me body: tourSeenAt and expensesOfferedAt", () => {
  const member = { signedIn: true as const, admitted: true, userId: "u1", name: "Ana", email: "ana@test.invalid", image: null, role: "user" as const };

  test("null before the tour (an existing account too), ISO after, and the body matches MeResponse", async () => {
    const [{ meBody }, { MeResponse }] = await Promise.all([import("@/lib/me"), import("@storelah/shared/api/contracts")]);
    const at = "2026-12-06T01:02:03.000Z";
    for (const [seen, want] of [
      [undefined, null],
      [null, null],
      [new Date(at), at],
      [at, at],
    ] as const) {
      const out = meBody({ ...member, aiConsentAt: at, tourSeenAt: seen, expensesOfferedAt: seen }, { gate: true, usage: [] });
      assert.equal(out.tourSeenAt, want);
      assert.equal(out.expensesOfferedAt, want);
      assert.ok(Value.Check(MeResponse, JSON.parse(JSON.stringify(out))), "matches MeResponse");
    }
  });

  test("an older server's body, without tourSeenAt or expensesOfferedAt, still matches MeResponse", async () => {
    const [{ meBody }, { MeResponse }] = await Promise.all([import("@/lib/me"), import("@storelah/shared/api/contracts")]);
    const older: Record<string, unknown> = JSON.parse(JSON.stringify(meBody(member, { gate: true, usage: [] })));
    delete older.tourSeenAt;
    delete older.expensesOfferedAt;
    assert.ok(Value.Check(MeResponse, older));
  });
});

describe("recordSeenOnce", { skip }, () => {
  let lib: Awaited<ReturnType<typeof load>>;
  const ids = [`test-tour-a-${randomUUID()}`, `test-tour-b-${randomUUID()}`];

  async function load() {
    const [client, t, drizzle, seen] = await Promise.all([
      import("@/lib/db/client"),
      import("@/lib/db/schema"),
      import("drizzle-orm"),
      import("@/lib/seen-once"),
    ]);
    return { ...client, t, ...drizzle, ...seen };
  }

  const stored = async (id: string) =>
    (await lib.db.select({ tour: lib.t.authUsers.tourSeenAt, offer: lib.t.authUsers.expensesOfferedAt }).from(lib.t.authUsers).where(lib.eq(lib.t.authUsers.id, id)))[0] ?? null;

  before(async () => {
    lib = await load();
    await lib.db.insert(lib.t.authUsers).values(ids.map((id) => ({ id, name: id, email: `${id}@test.invalid` })));
  });

  after(async () => {
    if (!lib) return;
    await lib.db.delete(lib.t.authUsers).where(lib.inArray(lib.t.authUsers.id, ids));
    await lib.pool.end();
  });

  test("a new or existing user has seen neither", async () => {
    assert.deepEqual(await stored(ids[0]), { tour: null, offer: null });
  });

  test("the tour: records the time once; again keeps the first; the offer and another user are untouched", async () => {
    const first = new Date("2026-12-06T01:00:00.000Z");
    assert.equal((await lib.recordSeenOnce(ids[0], "tour", first))?.toISOString(), first.toISOString());
    const again = await lib.recordSeenOnce(ids[0], "tour", new Date("2026-12-07T09:00:00.000Z"));
    assert.equal(again?.toISOString(), first.toISOString());
    assert.equal((await stored(ids[0]))?.tour?.toISOString(), first.toISOString());
    assert.equal((await stored(ids[0]))?.offer, null);
    assert.deepEqual(await stored(ids[1]), { tour: null, offer: null });
  });

  test("the Expenses offer: records the time once; again keeps the first; the tour's time stays", async () => {
    const first = new Date("2026-12-06T02:00:00.000Z");
    assert.equal((await lib.recordSeenOnce(ids[0], "expensesOffer", first))?.toISOString(), first.toISOString());
    const again = await lib.recordSeenOnce(ids[0], "expensesOffer", new Date("2026-12-07T09:00:00.000Z"));
    assert.equal(again?.toISOString(), first.toISOString());
    const now = await stored(ids[0]);
    assert.equal(now?.offer?.toISOString(), first.toISOString());
    assert.equal(now?.tour?.toISOString(), "2026-12-06T01:00:00.000Z");
    assert.deepEqual(await stored(ids[1]), { tour: null, offer: null });
  });

  test("an unknown user gives null and writes nothing", async () => {
    for (const what of ["tour", "expensesOffer"] as const) assert.equal(await lib.recordSeenOnce(`test-tour-missing-${randomUUID()}`, what), null);
  });
});
