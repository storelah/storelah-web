/**
 * The phone's first-open tour, shown once per account (round 93; POST /api/me/tour, src/lib/tour-seen.ts): recorded on
 * the user once, the first time kept on a retry, another user untouched. GET /api/me (src/lib/me.ts) reports it as an
 * ISO string, null before (so an existing account is shown the tour once), and the body still matches MeResponse.
 *
 * The database part needs a real, migrated Postgres (migration 0020 adds auth_users.tour_seen_at), so it is skipped
 * unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts for how to start one).
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Value } from "@sinclair/typebox/value";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

describe("GET /api/me body: tourSeenAt", () => {
  const member = { signedIn: true as const, admitted: true, userId: "u1", name: "Ana", email: "ana@test.invalid", image: null, role: "user" as const };

  test("null before the tour (an existing account too), ISO after, and the body matches MeResponse", async () => {
    const [{ meBody }, { MeResponse }] = await Promise.all([import("@/lib/me"), import("@storelah/shared/api/contracts")]);
    const at = "2026-12-06T01:02:03.000Z";
    for (const [tourSeenAt, want] of [
      [undefined, null],
      [null, null],
      [new Date(at), at],
      [at, at],
    ] as const) {
      const out = meBody({ ...member, aiConsentAt: at, tourSeenAt }, { gate: true, usage: [] });
      assert.equal(out.tourSeenAt, want);
      assert.ok(Value.Check(MeResponse, JSON.parse(JSON.stringify(out))), "matches MeResponse");
    }
  });

  test("an older server's body, without tourSeenAt, still matches MeResponse", async () => {
    const [{ meBody }, { MeResponse }] = await Promise.all([import("@/lib/me"), import("@storelah/shared/api/contracts")]);
    const older: Record<string, unknown> = JSON.parse(JSON.stringify(meBody(member, { gate: true, usage: [] })));
    delete older.tourSeenAt;
    assert.ok(Value.Check(MeResponse, older));
  });
});

describe("recordTourSeen", { skip }, () => {
  let lib: Awaited<ReturnType<typeof load>>;
  const ids = [`test-tour-a-${randomUUID()}`, `test-tour-b-${randomUUID()}`];

  async function load() {
    const [client, t, drizzle, tour] = await Promise.all([
      import("@/lib/db/client"),
      import("@/lib/db/schema"),
      import("drizzle-orm"),
      import("@/lib/tour-seen"),
    ]);
    return { ...client, t, ...drizzle, ...tour };
  }

  const stored = async (id: string) =>
    (await lib.db.select({ at: lib.t.authUsers.tourSeenAt }).from(lib.t.authUsers).where(lib.eq(lib.t.authUsers.id, id)))[0]?.at ?? null;

  before(async () => {
    lib = await load();
    await lib.db.insert(lib.t.authUsers).values(ids.map((id) => ({ id, name: id, email: `${id}@test.invalid` })));
  });

  after(async () => {
    if (!lib) return;
    await lib.db.delete(lib.t.authUsers).where(lib.inArray(lib.t.authUsers.id, ids));
    await lib.pool.end();
  });

  test("a new or existing user has not seen it", async () => {
    assert.equal(await stored(ids[0]), null);
  });

  test("records the time once; again keeps the first; another user is untouched", async () => {
    const first = new Date("2026-12-06T01:00:00.000Z");
    assert.equal((await lib.recordTourSeen(ids[0], first))?.toISOString(), first.toISOString());
    const again = await lib.recordTourSeen(ids[0], new Date("2026-12-07T09:00:00.000Z"));
    assert.equal(again?.toISOString(), first.toISOString());
    assert.equal((await stored(ids[0]))?.toISOString(), first.toISOString());
    assert.equal(await stored(ids[1]), null);
  });

  test("an unknown user gives null and writes nothing", async () => {
    assert.equal(await lib.recordTourSeen(`test-tour-missing-${randomUUID()}`), null);
  });
});
