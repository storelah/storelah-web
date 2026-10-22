/**
 * Better Auth's built-in rate limiter as it runs in production (NODE_ENV=production switches it on), with the app's
 * configuration (src/lib/auth.ts): callers are told apart by X-Real-IP (Railway's documented client-IP header), the
 * token endpoint is not limited per IP (AI providers refresh every user's tokens from shared addresses), registration
 * is limited per IP by the MCP guards in Postgres, and authorize keeps the built-in per-IP rule. Everything goes through
 * auth.handler in this process, with real tokens. Also: a limiter whose counter cannot be read answers 503, not 429.
 *
 * Needs a migrated throwaway Postgres (TEST_DATABASE_URL, as tenant-isolation.test.ts describes); skipped without one.
 * node's test runner runs each file in its own process, so NODE_ENV here touches no other test.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// Production behaviour, set before Better Auth is loaded (it reads NODE_ENV once, at import).
(process.env as Record<string, string>).NODE_ENV = "production";
process.env.DATABASE_URL = url ?? "postgres://unused@127.0.0.1:1/unused";
process.env.BETTER_AUTH_SECRET ??= "rate-limit-test-secret-0123456789abcdef0123456789";
process.env.BETTER_AUTH_URL = "http://localhost:3000";

const BASE = "http://localhost:3000";
const REDIRECT = "http://127.0.0.1:53682/callback";
const b64url = (b: Buffer) => b.toString("base64url");

describe("rate limits as in production", { skip }, () => {
  let lib: Awaited<ReturnType<typeof load>>;
  const users: string[] = [];
  const clients: string[] = [];
  // Six callers (documentation addresses, RFC 5737).
  const ips = Array.from({ length: 6 }, (_, i) => `198.51.100.${10 + i}`);

  async function load() {
    const [{ auth }, { db }, t, drizzle, crypto, plugin, ipHash] = await Promise.all([
      import("@/lib/auth"),
      import("@/lib/db/client"),
      import("@/lib/db/schema"),
      import("drizzle-orm"),
      import("better-auth/crypto"),
      import("@/lib/mcp/auth-plugin"),
      import("@/lib/ip-hash"),
    ]);
    return { auth, db, t, ...drizzle, makeSignature: crypto.makeSignature, plugin, ipHash };
  }

  const call = (path: string, init: RequestInit & { ip: string }) => {
    const headers = new Headers(init.headers);
    headers.set("x-real-ip", init.ip);
    return lib.auth.handler(new Request(`${BASE}/api/auth${path}`, { ...init, headers, redirect: "manual" }));
  };

  async function session(): Promise<{ userId: string; cookie: string }> {
    const ctx = await lib.auth.$context;
    const userId = `rl-test-${randomUUID()}`;
    await lib.db.insert(lib.t.authUsers).values({ id: userId, name: "rl", email: `${userId}@test.invalid`, emailVerified: true, prereleaseAt: new Date() });
    users.push(userId);
    const s = await ctx.internalAdapter.createSession(userId);
    return { userId, cookie: `${ctx.authCookies.sessionToken.name}=${encodeURIComponent(`${s.token}.${await lib.makeSignature(s.token, ctx.secret)}`)}` };
  }

  async function register(ip: string) {
    return call("/oauth2/register", {
      ip,
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "rate limit test", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }),
    });
  }

  /** Where a redirect goes: a 302's Location, or the JSON { url } Better Auth answers some requests with. */
  async function target(res: Response): Promise<URL> {
    const loc = res.headers.get("location") ?? ((await res.json().catch(() => ({}))) as { url?: string }).url;
    assert.ok(loc, `no redirect (${res.status})`);
    return new URL(loc, BASE);
  }

  before(async () => {
    lib = await load();
  });

  after(async () => {
    if (!lib) return;
    const { db, t, inArray, like } = lib;
    if (clients.length) await db.delete(t.authOauthClients).where(inArray(t.authOauthClients.clientId, clients));
    if (users.length) await db.delete(t.authUsers).where(inArray(t.authUsers.id, users));
    await db.delete(t.rateLimits).where(like(t.rateLimits.bucket, "burst:register"));
    await db.$client.end();
  });

  test("Better Auth's limiter is on, keyed by X-Real-IP, with token, register and revoke off", async () => {
    const ctx = await lib.auth.$context;
    assert.equal(ctx.rateLimit.enabled, true);
    assert.deepEqual(lib.auth.options.advanced?.ipAddress?.ipAddressHeaders, ["x-real-ip"]);
    assert.deepEqual(lib.auth.options.rateLimit?.customRules, { "/oauth2/token": false, "/oauth2/register": false, "/oauth2/revoke": false });
  });

  test("50 refreshes from one IP in a minute all succeed (Claude's and ChatGPT's servers share their addresses)", async () => {
    const ip = ips[0];
    const reg = await register(ip);
    const clientId = ((await reg.json()) as { client_id: string }).client_id;
    clients.push(clientId);
    const { cookie } = await session();
    const verifier = b64url(randomBytes(32));
    const challenge = b64url(createHash("sha256").update(verifier).digest());
    const q = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: REDIRECT, scope: "data:read offline_access", state: "s", code_challenge: challenge, code_challenge_method: "S256", resource: `${BASE}/mcp` });
    let to = await target(await call(`/oauth2/authorize?${q}`, { ip, headers: { cookie } }));
    if (to.pathname === "/connect/consent") {
      to = await target(await call("/oauth2/consent", { ip, method: "POST", headers: { cookie, origin: BASE, "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ accept: true, oauth_query: to.search.slice(1) }) }));
    }
    const code = to.searchParams.get("code");
    assert.ok(code, `no code: ${to}`);
    const token = (form: Record<string, string>) => call("/oauth2/token", { ip, method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form) });
    const first = await token({ grant_type: "authorization_code", code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier, resource: `${BASE}/mcp` });
    assert.equal(first.status, 200);
    let refresh = ((await first.json()) as { refresh_token: string }).refresh_token;
    const statuses: number[] = [];
    for (let i = 0; i < 50; i++) {
      const res = await token({ grant_type: "refresh_token", refresh_token: refresh, client_id: clientId, resource: `${BASE}/mcp` });
      statuses.push(res.status);
      if (res.status === 200) refresh = ((await res.json()) as { refresh_token: string }).refresh_token;
    }
    assert.deepEqual([...new Set(statuses)], [200], `statuses: ${statuses.join(",")}`);
  });

  test("authorize keeps the built-in per-IP rule, and two X-Real-IP values are counted apart", async () => {
    const { cookie } = await session();
    const q = new URLSearchParams({ response_type: "code", client_id: clients[0], redirect_uri: REDIRECT, scope: "data:read", state: "a", code_challenge: b64url(randomBytes(32)), code_challenge_method: "S256", resource: `${BASE}/mcp` });
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) statuses.push((await call(`/oauth2/authorize?${q}`, { ip: ips[1], headers: { cookie } })).status);
    assert.ok(statuses.slice(0, 30).every((s) => s !== 429), `blocked early: ${statuses.join(",")}`);
    assert.equal(statuses[30], 429, "the 31st authorize from one IP in a minute");
    assert.notEqual((await call(`/oauth2/authorize?${q}`, { ip: ips[2], headers: { cookie } })).status, 429, "another IP has its own count");
  });

  test("registration: 429 after its per-IP limit, another IP still registers", async () => {
    const limit = 10;
    const statuses: number[] = [];
    for (let i = 0; i <= limit; i++) {
      const res = await register(ips[3]);
      statuses.push(res.status);
      if (res.ok) clients.push(((await res.json()) as { client_id: string }).client_id);
    }
    assert.ok(statuses.slice(0, limit).every((s) => s === 200 || s === 201), statuses.join(","));
    assert.equal(statuses[limit], 429);
    const other = await register(ips[4]);
    assert.ok(other.status === 200 || other.status === 201, `another IP: ${other.status}`);
    clients.push(((await other.json()) as { client_id: string }).client_id);
    // Counted under a salted hash of the address.
    const { db, t, eq } = lib;
    const rows = await db.select({ subject: t.rateLimits.subject }).from(t.rateLimits).where(eq(t.rateLimits.bucket, "burst:register"));
    assert.ok(rows.some((r) => r.subject === lib.ipHash.ipSubject(ips[3])) && rows.every((r) => !r.subject.includes(ips[3])));
  });

  test("a limiter whose counter cannot be read answers 503, not 429", async () => {
    const failing = async () => {
      throw new Error("database is down");
    };
    await assert.rejects(
      lib.plugin.limitIp("register", new Request(`${BASE}/x`, { headers: { "x-real-ip": ips[5] } }), failing),
      (e: unknown) => {
        const err = e as { statusCode?: number; body?: { error?: string } };
        return err.statusCode === 503 && err.body?.error === "temporarily_unavailable";
      },
    );
  });
});
