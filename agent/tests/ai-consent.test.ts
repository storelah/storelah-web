/**
 * AI processing consent (POST /api/me/consent, src/lib/consent.ts): recorded on the user once, the first time kept on a
 * retry, another user untouched, an unknown user reported as null. GET /api/me (src/lib/me.ts) reports it as an ISO
 * string, null before consent, and the body still matches the shared MeResponse contract.
 *
 * The database part needs a real, migrated Postgres (migration 0002 adds auth_users.ai_consent_at), so it is skipped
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

describe("GET /api/me body: aiConsentAt", () => {
  const member = { signedIn: true as const, admitted: true, userId: "u1", name: "Ana", email: "ana@test.invalid", image: null, role: "user" as const };

  test("null before consent, ISO after (from a Date or a string), and the body matches MeResponse", async () => {
    const [{ meBody }, { MeResponse }] = await Promise.all([import("@/lib/me"), import("@storelah/shared/api/contracts")]);
    const at = "2026-10-16T01:02:03.000Z";
    for (const [aiConsentAt, want] of [
      [undefined, null],
      [null, null],
      [new Date(at), at],
      [at, at],
    ] as const) {
      const out = meBody({ ...member, aiConsentAt }, { gate: true, usage: [] });
      assert.equal(out.aiConsentAt, want);
      assert.ok(Value.Check(MeResponse, JSON.parse(JSON.stringify(out))), "matches MeResponse");
    }
  });
});

describe("recordAiConsent", { skip }, () => {
  let lib: Awaited<ReturnType<typeof load>>;
  const ids = [`test-consent-a-${randomUUID()}`, `test-consent-b-${randomUUID()}`];

  async function load() {
    const [client, t, drizzle, consent] = await Promise.all([
      import("@/lib/db/client"),
      import("@/lib/db/schema"),
      import("drizzle-orm"),
      import("@/lib/consent"),
    ]);
    return { ...client, t, ...drizzle, ...consent };
  }

  const stored = async (id: string) =>
    (await lib.db.select({ at: lib.t.authUsers.aiConsentAt }).from(lib.t.authUsers).where(lib.eq(lib.t.authUsers.id, id)))[0]?.at ?? null;

  before(async () => {
    lib = await load();
    await lib.db.insert(lib.t.authUsers).values(ids.map((id) => ({ id, name: id, email: `${id}@test.invalid` })));
  });

  after(async () => {
    if (!lib) return;
    await lib.db.delete(lib.t.authUsers).where(lib.inArray(lib.t.authUsers.id, ids));
    await lib.pool.end();
  });

  test("a new user has not consented", async () => {
    assert.equal(await stored(ids[0]), null);
  });

  test("records the time once; agreeing again keeps the first; another user is untouched", async () => {
    const first = new Date("2026-10-16T01:00:00.000Z");
    const got = await lib.recordAiConsent(ids[0], first);
    assert.equal(got?.toISOString(), first.toISOString());
    assert.equal((await stored(ids[0]))?.toISOString(), first.toISOString());

    const again = await lib.recordAiConsent(ids[0], new Date("2026-10-17T09:00:00.000Z"));
    assert.equal(again?.toISOString(), first.toISOString());
    assert.equal((await stored(ids[0]))?.toISOString(), first.toISOString());

    assert.equal(await stored(ids[1]), null);
  });

  test("an unknown user gives null and writes nothing", async () => {
    assert.equal(await lib.recordAiConsent(`test-consent-missing-${randomUUID()}`), null);
  });
});
