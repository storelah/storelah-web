/**
 * Settings → Connected AIs (src/lib/mcp/connections.ts): the list of connected AI apps (from consents and live refresh
 * tokens, named by their metadata host or registered name), Disconnect (consent gone, refresh tokens revoked, nothing
 * of another person's touched), and recent activity from mcp_calls under the person's own tenant. Needs a migrated
 * throwaway Postgres (TEST_DATABASE_URL, as tenant-isolation.test.ts describes); skipped without one.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
process.env.DATABASE_URL = url ?? process.env.DATABASE_URL ?? "postgres://unused@127.0.0.1:1/unused";

const load = async () => {
  const [conn, { db, withTenant }, t, drizzle] = await Promise.all([import("@/lib/mcp/connections"), import("@/lib/db/client"), import("@/lib/db/schema"), import("drizzle-orm")]);
  return { conn, db, withTenant, t, ...drizzle };
};
type Lib = Awaited<ReturnType<typeof load>>;

const CIMD = `https://claude.ai/oauth/test-${randomUUID()}`;
const DCR = `dcr-${randomUUID()}`;

describe("Connected AIs", { skip }, () => {
  let lib: Lib;
  const people: { id: string; tenantId: string }[] = [];

  async function person(name: string) {
    const { db, t } = lib;
    const [tenant] = await db.insert(t.tenants).values({ name }).returning({ id: t.tenants.id });
    const id = `conn-test-${name}-${randomUUID()}`;
    await db.insert(t.authUsers).values({ id, name, email: `${id}@test.invalid`, tenantId: tenant.id });
    people.push({ id, tenantId: tenant.id });
    return { id, tenantId: tenant.id };
  }

  async function token(userId: string, clientId: string, scopes: string[], extra: { revoked?: Date; expiresAt?: Date } = {}) {
    const { db, t } = lib;
    await db.insert(t.authOauthRefreshTokens).values({ id: randomUUID(), token: randomUUID(), clientId, userId, scopes, createdAt: new Date(), expiresAt: extra.expiresAt ?? new Date(Date.now() + 86_400_000), revoked: extra.revoked ?? null });
  }

  before(async () => {
    lib = await load();
    const { db, t } = lib;
    await db.insert(t.authOauthClients).values([
      { id: randomUUID(), clientId: CIMD, name: "Claude Code", clientDiscoveryId: "cimd", redirectUris: ["http://127.0.0.1/callback"], tokenEndpointAuthMethod: "none" },
      { id: randomUUID(), clientId: DCR, name: "Cursor", redirectUris: ["https://www.cursor.com/agents/mcp/oauth/callback"], tokenEndpointAuthMethod: "none" },
    ]);
  });

  after(async () => {
    if (!lib) return;
    const { db, t, inArray } = lib;
    await db.delete(t.authOauthClients).where(inArray(t.authOauthClients.clientId, [CIMD, DCR]));
    if (people.length) {
      await db.delete(t.authUsers).where(inArray(t.authUsers.id, people.map((p) => p.id)));
      await db.delete(t.tenants).where(inArray(t.tenants.id, people.map((p) => p.tenantId)));
    }
    await db.$client.end();
  });

  test("lists consented apps and apps with a live refresh token, named and with their scopes in words; last used from mcp_calls", async () => {
    const { db, t, withTenant, conn } = lib;
    const a = await person("a");
    const connectedAt = new Date("2026-10-20T01:00:00Z");
    await db.insert(t.authOauthConsents).values({ id: randomUUID(), clientId: CIMD, userId: a.id, scopes: ["data:read", "offline_access"], createdAt: connectedAt, updatedAt: connectedAt });
    await token(a.id, DCR, ["data:read", "data:write", "offline_access"]);
    // A dead token (revoked) of the same app does not keep it listed on its own.
    await token(a.id, CIMD, ["data:read"], { revoked: new Date() });
    await withTenant(a.tenantId, (tx) => tx.insert(t.mcpCalls).values({ tenantId: a.tenantId, userId: a.id, clientId: CIMD, tool: "query_entries", appSlug: "spending", ok: true, ms: 5 }));

    const list = await conn.listConnections(a.id, a.tenantId);
    assert.deepEqual(
      list.map((c) => [c.clientId, c.name, c.host, c.allows]),
      [
        [CIMD, "Claude Code", "claude.ai", ["Read your apps and entries"]],
        [DCR, "Cursor", "www.cursor.com", ["Read your apps and entries", "Add, change and delete entries"]],
      ],
    );
    assert.equal(list[0].connectedAt?.toISOString(), connectedAt.toISOString());
    assert.ok(list[0].lastUsedAt);
    assert.equal(list[1].lastUsedAt, null);
  });

  test("disconnect removes the consent and revokes the tokens of that app for that person only", async () => {
    const { db, t, eq, and, isNull, conn } = lib;
    const a = await person("a2");
    const b = await person("b2");
    for (const p of [a, b]) {
      await db.insert(t.authOauthConsents).values({ id: randomUUID(), clientId: CIMD, userId: p.id, scopes: ["data:read"], createdAt: new Date(), updatedAt: new Date() });
      await token(p.id, CIMD, ["data:read", "offline_access"]);
    }
    await token(a.id, DCR, ["data:read"]);

    assert.equal(await conn.disconnect(a.id, CIMD), true);
    const live = (userId: string, clientId: string) =>
      db.select().from(t.authOauthRefreshTokens).where(and(eq(t.authOauthRefreshTokens.userId, userId), eq(t.authOauthRefreshTokens.clientId, clientId), isNull(t.authOauthRefreshTokens.revoked)));
    const consents = (userId: string) => db.select().from(t.authOauthConsents).where(and(eq(t.authOauthConsents.userId, userId), eq(t.authOauthConsents.clientId, CIMD)));
    assert.equal((await consents(a.id)).length, 0);
    assert.equal((await live(a.id, CIMD)).length, 0);
    assert.equal((await live(a.id, DCR)).length, 1, "another app of the same person stays connected");
    assert.equal((await consents(b.id)).length, 1, "another person's consent stays");
    assert.equal((await live(b.id, CIMD)).length, 1, "another person's token stays");
    assert.deepEqual((await conn.listConnections(a.id, a.tenantId)).map((c) => c.clientId), [DCR]);
    assert.equal(await conn.disconnect(a.id, CIMD), false, "nothing left to disconnect");
  });

  test("recent activity: the person's own calls, newest first, in plain words, at most 20", async () => {
    const { t, withTenant, conn } = lib;
    const a = await person("a3");
    const b = await person("b3");
    await withTenant(b.tenantId, (tx) => tx.insert(t.mcpCalls).values({ tenantId: b.tenantId, userId: b.id, clientId: DCR, tool: "delete_entry", ok: true, ms: 1 }));
    for (let i = 0; i < 25; i++) {
      await withTenant(a.tenantId, (tx) =>
        tx.insert(t.mcpCalls).values({ tenantId: a.tenantId, userId: a.id, clientId: CIMD, tool: i === 24 ? "aggregate_entries" : "list_apps", appSlug: i === 24 ? "spending" : null, ok: i !== 23, ms: 1, createdAt: new Date(Date.UTC(2026, 9, 22, 0, i)) }),
      );
    }
    const rows = await conn.recentActivity(a.id, a.tenantId);
    assert.equal(rows.length, 20);
    assert.deepEqual([rows[0].what, rows[0].appSlug, rows[0].clientName, rows[0].ok], ["Added up entries", "spending", "Claude Code", true]);
    assert.equal(rows[1].ok, false);
    assert.ok(rows.every((r) => r.tool !== "delete_entry"), "another person's activity is not shown");
    assert.ok(rows.every((r, i) => i === 0 || r.at <= rows[i - 1].at));
  });

  test("Clear activity deletes this person's calls only; the purge removes calls older than 90 days and keeps newer ones", async () => {
    const { t, withTenant, conn, db, eq } = lib;
    const a = await person("a4");
    const b = await person("b4");
    const row = (p: { id: string; tenantId: string }, createdAt?: Date) =>
      withTenant(p.tenantId, (tx) => tx.insert(t.mcpCalls).values({ tenantId: p.tenantId, userId: p.id, clientId: CIMD, tool: "list_apps", ok: true, ms: 1, ...(createdAt ? { createdAt } : {}) }));
    await row(a);
    await row(a);
    await row(b);
    assert.equal(await conn.clearActivity(a.id, a.tenantId), 2);
    assert.deepEqual(await conn.recentActivity(a.id, a.tenantId), []);
    assert.equal((await conn.recentActivity(b.id, b.tenantId)).length, 1, "another person's activity stays");
    // Retention: 91 days old goes, 89 days old stays.
    const day = 86_400_000;
    await row(a, new Date(Date.now() - 91 * day));
    await row(a, new Date(Date.now() - 89 * day));
    assert.ok((await conn.purgeOldActivity(true)) >= 1);
    const left = await db.select().from(t.mcpCalls).where(eq(t.mcpCalls.userId, a.id));
    assert.equal(left.length, 1);
    assert.ok(Date.now() - left[0].createdAt.getTime() < 90 * day);
    assert.equal(conn.ACTIVITY_DAYS, 90);
  });
});
