/**
 * The MCP layer end to end against a running server (docs/architecture/mcp.md): discovery, client registration (DCR
 * and a real Client ID Metadata Document), sign-in, authorization with PKCE, consent, tokens, refresh rotation,
 * revocation, and every tool through a real MCP client with its numbers compared to SQL. One line per check, PASS or
 * FAIL, and a non-zero exit when any fails.
 *
 *   pnpm dev --port 3100            (BETTER_AUTH_URL=http://localhost:3100 in .env)
 *   pnpm mcp:check                  (MCP_CHECK_URL to point elsewhere; default BETTER_AUTH_URL)
 *
 * Google cannot be driven from a script, so the test people get their sessions written straight into auth_sessions
 * (with the cookie signed as Better Auth signs it): one admitted, one not. Everything after that goes through the
 * server's own endpoints. It makes its own workspaces and deletes them, their clients and their tokens at the end.
 * Writes to the database named by DATABASE_DIRECT_URL (else DATABASE_URL): use a dev database, never production.
 * --keep leaves the test data in place and prints an access token (for MCP Inspector).
 */
import "dotenv/config";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { Client as Pg } from "pg";

const BASE = (process.env.MCP_CHECK_URL || process.env.BETTER_AUTH_URL || "http://localhost:3100").replace(/\/$/, "");
const ISSUER = `${BASE}/api/auth`;
const MCP_URL = `${BASE}/mcp`;
const SECRET = process.env.BETTER_AUTH_SECRET ?? "";
const KEEP = process.argv.includes("--keep");
const CLAUDE_CODE_CIMD = "https://claude.ai/oauth/claude-code-client-metadata";

const pg = new Pg({ connectionString: process.env.DATABASE_DIRECT_URL || process.env.DATABASE_URL });
let failed = 0;
let passed = 0;

/** Runs one check: PASS with what it saw, or FAIL with why. A failing check never stops the ones after it. */
async function check(name: string, fn: () => Promise<string | void>): Promise<void> {
  try {
    const detail = await fn();
    passed++;
    console.log(`PASS ${name}${detail ? `: ${detail}` : ""}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}: ${(e as Error).message}`);
  }
}

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(message);
}

const b64url = (b: Buffer) => b.toString("base64url");
const decodeJwt = (jwt: string) => JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString()) as Record<string, unknown>;

// ---- people and sessions -----------------------------------------------------------------------------------------

type Person = { id: string; email: string; cookie: string; sessionId: string };

/** A user with a session, as Google sign-in would leave them, and the session cookie Better Auth would have set. */
async function person(label: string, admitted: boolean): Promise<Person> {
  const id = `mcp-check-${label}-${randomUUID()}`;
  const email = `${id}@mcp-check.invalid`;
  await pg.query(`insert into auth_users (id, name, email, email_verified, prerelease_at) values ($1, $2, $3, true, $4)`, [id, `MCP check ${label}`, email, admitted ? new Date() : null]);
  const sessionId = randomUUID();
  const token = b64url(randomBytes(24));
  await pg.query(`insert into auth_sessions (id, user_id, token, expires_at) values ($1, $2, $3, now() + interval '1 hour')`, [sessionId, id, token]);
  // better-call's signCookieValue: "<token>.<base64 HMAC-SHA256>", URI-encoded.
  const signature = createHmac("sha256", SECRET).update(token).digest("base64");
  return { id, email, sessionId, cookie: `better-auth.session_token=${encodeURIComponent(`${token}.${signature}`)}` };
}

async function cleanup(people: Person[], clientIds: string[]) {
  const ids = people.map((p) => p.id);
  const tenants = (await pg.query<{ tenant_id: string }>(`select tenant_id from auth_users where id = any($1) and tenant_id is not null`, [ids])).rows.map((r) => r.tenant_id);
  await pg.query(`delete from auth_oauth_clients where client_id = any($1) or user_id = any($2)`, [clientIds, ids]);
  await pg.query(`delete from auth_users where id = any($1)`, [ids]);
  if (tenants.length) await pg.query(`delete from tenants where id = any($1)`, [tenants]);
}

// ---- OAuth helpers -----------------------------------------------------------------------------------------------

/** A PKCE pair, S256. */
function pkce() {
  const verifier = b64url(randomBytes(32));
  return { verifier, challenge: b64url(createHash("sha256").update(verifier).digest()) };
}

type Authorization = { clientId: string; redirectUri: string; scope: string; verifier: string; state: string };

/** GET /oauth2/authorize as the browser would send it, without following the redirect. */
async function authorize(a: Authorization & { challenge: string }, cookie?: string) {
  const q = new URLSearchParams({
    response_type: "code",
    client_id: a.clientId,
    redirect_uri: a.redirectUri,
    scope: a.scope,
    state: a.state,
    code_challenge: a.challenge,
    code_challenge_method: "S256",
    resource: MCP_URL,
  });
  // Node's fetch always sends sec-fetch-mode: cors, so Better Auth answers with the redirect as JSON ({ redirect, url })
  // instead of a 302 (handleRedirect); a browser's navigation gets the 302. Both are read as the same redirect.
  const res = await fetch(`${ISSUER}/oauth2/authorize?${q}`, { redirect: "manual", headers: cookie ? { cookie } : {} });
  if (res.status === 200) {
    const body = (await res.json().catch(() => ({}))) as { redirect?: boolean; url?: string };
    if (body.redirect && body.url) return { status: 302, location: body.url, body: "" };
    return { status: 200, location: "", body: JSON.stringify(body) };
  }
  return { status: res.status, location: res.headers.get("location") ?? "", body: res.status >= 400 ? await res.text() : "" };
}

/** The consent page's Allow (or Cancel): POST /oauth2/consent with the page's signed query. */
async function consent(cookie: string, consentLocation: string, accept: boolean) {
  const query = new URL(consentLocation, BASE).search.slice(1);
  const res = await fetch(`${ISSUER}/oauth2/consent`, {
    method: "POST",
    headers: { cookie, "content-type": "application/json", origin: BASE },
    body: JSON.stringify({ accept, oauth_query: query }),
  });
  const body = (await res.json().catch(() => ({}))) as { url?: string; redirect?: boolean };
  assert(res.ok && body.url, `consent answered ${res.status} ${JSON.stringify(body)}`);
  return new URL(body.url!);
}

type Tokens = { access_token: string; refresh_token?: string; token_type: string; expires_in: number; scope: string };

async function tokenRequest(form: Record<string, string>) {
  const res = await fetch(`${ISSUER}/oauth2/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form) });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as Tokens & { error?: string; error_description?: string } };
}

/** The whole dance for an already-registered client: authorize, consent when asked, code for tokens. */
async function connect(p: Person, clientId: string, redirectUri: string, scope: string): Promise<{ tokens: Tokens; redirect: URL; askedConsent: boolean }> {
  const { verifier, challenge } = pkce();
  const state = b64url(randomBytes(12));
  const a = await authorize({ clientId, redirectUri, scope, verifier, state, challenge }, p.cookie);
  assert(a.status === 302, `authorize answered ${a.status} ${a.body.slice(0, 200)}`);
  let redirect = new URL(a.location, BASE);
  const askedConsent = redirect.pathname === "/connect/consent";
  if (askedConsent) redirect = await consent(p.cookie, a.location, true);
  assert(redirect.searchParams.get("state") === state, `state came back as ${redirect.searchParams.get("state")}`);
  const code = redirect.searchParams.get("code");
  assert(code, `no code in ${redirect}`);
  const t = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: clientId, code_verifier: verifier, resource: MCP_URL });
  assert(t.status === 200, `token answered ${t.status} ${JSON.stringify(t.body)}`);
  return { tokens: t.body, redirect, askedConsent };
}

/** POST /oauth2/register as an MCP client with a loopback callback (no application_type: "infer" decides). */
async function registerClient(name: string, redirectUri: string): Promise<string> {
  const res = await fetch(`${ISSUER}/oauth2/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: name, redirect_uris: [redirectUri], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }),
  });
  const body = (await res.json().catch(() => ({}))) as { client_id?: string; client_secret?: string; error?: string };
  assert(res.status === 200 || res.status === 201, `register answered ${res.status} ${JSON.stringify(body)}`);
  assert(body.client_id && !body.client_secret, `expected a public client, got ${JSON.stringify(body)}`);
  return body.client_id;
}

// ---- the checks --------------------------------------------------------------------------------------------------

async function main() {
  assert(SECRET, "BETTER_AUTH_SECRET is not set");
  await pg.connect();
  const people: Person[] = [];
  const clients: string[] = [];
  const state: { accessToken?: string; readToken?: string; refresh?: string; clientId?: string } = {};
  try {
    const alice = await person("a", true);
    const outsider = await person("x", false);
    people.push(alice, outsider);

    console.log(`mcp-check against ${BASE}`);

    // -- discovery --
    await check("protected-resource metadata (RFC 9728)", async () => {
      const res = await fetch(`${BASE}/.well-known/oauth-protected-resource/mcp`);
      const doc = (await res.json()) as { resource: string; authorization_servers: string[]; scopes_supported: string[] };
      assert(res.status === 200, `status ${res.status}`);
      assert(doc.resource === MCP_URL, `resource ${doc.resource}`);
      assert(doc.authorization_servers[0] === ISSUER, `authorization_servers ${doc.authorization_servers}`);
      assert(JSON.stringify([...doc.scopes_supported].sort()) === JSON.stringify(["data:read", "data:write"]), `scopes_supported ${doc.scopes_supported}`);
      return `resource=${doc.resource} issuer=${doc.authorization_servers[0]} scopes=${doc.scopes_supported.join(" ")}`;
    });

    for (const path of ["/.well-known/oauth-authorization-server/api/auth", "/.well-known/openid-configuration/api/auth"]) {
      await check(`authorization-server metadata at ${path}`, async () => {
        const res = await fetch(`${BASE}${path}`);
        assert(res.status === 200, `status ${res.status}`);
        const m = (await res.json()) as Record<string, unknown>;
        const list = (k: string) => (m[k] as string[] | undefined) ?? [];
        assert(m.issuer === ISSUER, `issuer ${m.issuer}`);
        assert(list("code_challenge_methods_supported").includes("S256"), "no S256");
        assert(m.client_id_metadata_document_supported === true, "no client_id_metadata_document_supported");
        assert(list("token_endpoint_auth_methods_supported").includes("none"), "no 'none' auth method");
        assert(m.registration_endpoint === `${ISSUER}/oauth2/register`, `registration_endpoint ${m.registration_endpoint}`);
        assert(list("scopes_supported").includes("offline_access"), "no offline_access");
        assert(m.authorization_response_iss_parameter_supported === true, "no authorization_response_iss_parameter_supported");
        return `issuer=${m.issuer} grant_types=${list("grant_types_supported").join(",")}`;
      });
    }

    // -- registration (DCR) --
    const redirectUri = "http://127.0.0.1:53682/callback";
    let dcrClient = "";
    await check("DCR registers a public client with a loopback redirect", async () => {
      dcrClient = await registerClient("MCP check client", redirectUri);
      clients.push(dcrClient);
      const row = (await pg.query<{ application_type: string | null; token_endpoint_auth_method: string }>(`select application_type, token_endpoint_auth_method from auth_oauth_clients where client_id = $1`, [dcrClient])).rows[0];
      return `client_id=${dcrClient} application_type=${row?.application_type} auth=${row?.token_endpoint_auth_method}`;
    });

    // -- sign-in page and the resumable Google sign-in --
    await check("authorize without a session goes to /connect with a signed query", async () => {
      const { challenge, verifier } = pkce();
      const a = await authorize({ clientId: dcrClient, redirectUri, scope: "data:read offline_access", verifier, state: "s1", challenge });
      const to = new URL(a.location, BASE);
      assert(a.status === 302 && to.pathname === "/connect" && to.searchParams.has("sig"), `${a.status} ${a.location}`);
      const page = await fetch(to);
      const html = await page.text();
      assert(page.status === 200 && html.includes("Sign in to connect"), `/connect answered ${page.status}`);
      // The page's Google button posts the signed query with the sign-in; Better Auth verifies it before Google.
      const signIn = await fetch(`${ISSUER}/sign-in/social`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: BASE },
        body: JSON.stringify({ provider: "google", callbackURL: "/", oauth_query: to.search.slice(1) }),
      });
      const body = (await signIn.json()) as { url?: string };
      assert(signIn.ok && body.url?.startsWith("https://accounts.google.com/"), `sign-in/social answered ${signIn.status} ${JSON.stringify(body).slice(0, 200)}`);
      const forged = new URLSearchParams(to.search);
      forged.set("scope", "data:read data:write offline_access");
      const bad = await fetch(`${ISSUER}/sign-in/social`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: BASE },
        body: JSON.stringify({ provider: "google", callbackURL: "/", oauth_query: forged.toString() }),
      });
      assert(bad.status === 400, `a forged oauth_query answered ${bad.status}`);
      return "page 200, sign-in/social with oauth_query -> Google, forged query -> 400";
    });

    await check("consent page refuses a signed-in person without the pre-release code", async () => {
      const { challenge, verifier } = pkce();
      const a = await authorize({ clientId: dcrClient, redirectUri, scope: "data:read", verifier, state: "s2", challenge }, outsider.cookie);
      const to = new URL(a.location, BASE);
      assert(a.status === 302 && to.pathname === "/connect/consent", `${a.status} ${a.location}`);
      const html = await (await fetch(to, { headers: { cookie: outsider.cookie } })).text();
      assert(html.includes("can’t connect yet") && html.includes("Enter the pre-release code"), "no refusal on the page");
      const denied = await consent(outsider.cookie, a.location, false);
      assert(denied.searchParams.get("error") === "access_denied", `cancel went to ${denied}`);
      return `cancel -> ${denied.searchParams.get("error")}, iss=${denied.searchParams.get("iss")}`;
    });

    // -- the full flow for an admitted person --
    await check("authorize (PKCE S256 + resource) -> consent -> code -> tokens", async () => {
      const r = await connect(alice, dcrClient, redirectUri, "data:read data:write offline_access");
      assert(r.askedConsent, "the first authorization did not ask for consent");
      assert(r.redirect.searchParams.get("iss") === ISSUER, `iss on the redirect: ${r.redirect.searchParams.get("iss")}`);
      const claims = decodeJwt(r.tokens.access_token);
      assert(claims.aud === MCP_URL || (Array.isArray(claims.aud) && claims.aud.includes(MCP_URL)), `aud ${claims.aud}`);
      assert(claims.sub === alice.id, `sub ${claims.sub}`);
      assert(claims.iss === ISSUER, `iss ${claims.iss}`);
      assert(String(claims.scope).split(" ").includes("data:write"), `scope ${claims.scope}`);
      assert(r.tokens.refresh_token, "no refresh token");
      state.accessToken = r.tokens.access_token;
      state.refresh = r.tokens.refresh_token;
      state.clientId = dcrClient;
      return `iss=${r.redirect.searchParams.get("iss")} aud=${claims.aud} sub=${claims.sub} scope="${claims.scope}" azp=${claims.azp} exp-iat=${Number(claims.exp) - Number(claims.iat)}s`;
    });

    await check("a second authorization by the same client skips the consent page", async () => {
      const r = await connect(alice, dcrClient, redirectUri, "data:read data:write offline_access");
      assert(!r.askedConsent, "consent was asked again");
      return "302 straight back with a code";
    });

    // -- CIMD with Claude Code's real metadata document --
    await check("CIMD: Claude Code's metadata URL as client_id, any loopback port", async () => {
      const port = 40000 + Math.floor(Math.random() * 20000);
      const r = await connect(alice, CLAUDE_CODE_CIMD, `http://127.0.0.1:${port}/callback`, "data:read offline_access");
      clients.push(CLAUDE_CODE_CIMD);
      const row = (await pg.query<{ name: string; client_discovery_id: string; redirect_uris: string[] }>(`select name, client_discovery_id, redirect_uris from auth_oauth_clients where client_id = $1`, [CLAUDE_CODE_CIMD])).rows[0];
      assert(row?.client_discovery_id === "cimd", `stored as ${JSON.stringify(row)}`);
      const claims = decodeJwt(r.tokens.access_token);
      assert(claims.azp === CLAUDE_CODE_CIMD, `azp ${claims.azp}`);
      state.readToken = r.tokens.access_token;
      return `fetched "${row.name}" (registered ${row.redirect_uris.join(", ")}), accepted port ${port}, token scope "${claims.scope}"`;
    });

    // -- refresh rotation --
    await check("refresh rotates; the old token is refused after the reuse window", async () => {
      const first = await tokenRequest({ grant_type: "refresh_token", refresh_token: state.refresh!, client_id: dcrClient, resource: MCP_URL });
      assert(first.status === 200 && first.body.refresh_token && first.body.refresh_token !== state.refresh, `refresh answered ${first.status} ${JSON.stringify(first.body)}`);
      const replay = await tokenRequest({ grant_type: "refresh_token", refresh_token: state.refresh!, client_id: dcrClient, resource: MCP_URL });
      const replayed = replay.status === 200 && replay.body.refresh_token === first.body.refresh_token;
      console.log("     waiting 31 s for the 30 s reuse window to close…");
      await new Promise((r) => setTimeout(r, 31_000));
      const late = await tokenRequest({ grant_type: "refresh_token", refresh_token: state.refresh!, client_id: dcrClient, resource: MCP_URL });
      assert(late.status === 400 && late.body.error === "invalid_grant", `old token after the window: ${late.status} ${JSON.stringify(late.body)}`);
      const family = await tokenRequest({ grant_type: "refresh_token", refresh_token: first.body.refresh_token!, client_id: dcrClient, resource: MCP_URL });
      return `rotated; reuse within 30 s ${replayed ? "replayed the same response" : `answered ${replay.status}`}; after: ${late.body.error}; newest token of that family then: ${family.status} ${family.body.error ?? "ok"}`;
    });
  } finally {
    if (KEEP) console.log(`kept test data; access token:\n${state.accessToken}`);
    else await cleanup(people, clients).catch((e) => console.log(`cleanup failed: ${(e as Error).message}`));
    await pg.end();
  }
  console.log(`mcp-check: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
