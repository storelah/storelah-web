/**
 * Better Auth: Google sign-in (web and the mobile app), plus Sign in with Apple for the iOS app when configured.
 * Sessions live in Postgres (auth_* tables) and are read with `auth.api.getSession({ headers })` on the server.
 *
 * It is also the OAuth 2.1 authorization server of the MCP layer (docs/architecture/mcp.md): jwt() signs the access
 * tokens, mcp() issues them for `<BETTER_AUTH_URL>/mcp`, cimd() (guardedCimd) accepts clients that name themselves by a metadata URL
 * (Claude, Claude Code, ChatGPT), and DCR stays on for the clients that register instead (Cursor, Gemini CLI).
 */
import { expo } from "@better-auth/expo";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { jwt } from "better-auth/plugins";
import { deleteAccountData } from "@/lib/account-delete";
import { SIMULATE_COOKIE } from "@/lib/admin/simulation-token";
import { db } from "@/lib/db/client";
import {
  authAccounts,
  authJwks,
  authOauthAccessTokens,
  authOauthClientAssertions,
  authOauthClientResources,
  authOauthClients,
  authOauthConsents,
  authOauthRefreshTokens,
  authOauthResources,
  authSessions,
  authUsers,
  authVerifications,
} from "@/lib/db/schema";
import { env } from "@/lib/env";
import { guardedCimd, mcpAuthGuards } from "@/lib/mcp/auth-plugin";
import { fetchClientMetadataResource } from "@/lib/mcp/cimd-fetch";
import { CONNECT_CONSENT_PAGE, CONNECT_LOGIN_PAGE, mcpResourceUrl, OAUTH_SCOPES } from "@storelah/shared/mcp/scopes";

const cfg = env.auth();
if (!cfg.google) console.warn("[auth] GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET not set: Google sign-in is disabled.");

/** The mobile app's deep-link scheme (apps/mobile/app.config.ts `scheme`): sign-in redirects back to it. */
export const MOBILE_APP_ORIGIN = "storelah://";
/** The iOS bundle id (apps/mobile/app.config.ts): the audience of the idToken the app gets from Apple. */
export const MOBILE_APP_BUNDLE_ID = "com.storelah.app";

type AuthConfig = ReturnType<typeof env.auth>;

/** Where a sign-in that fails before its own errorCallbackURL is known goes: the landing page. */
export const SIGN_IN_ERROR_URL = "/";

/** Origins besides our own that may start a sign-in and be redirected back to: the app, and dev builds outside production. */
export function trustedOrigins(c: Pick<AuthConfig, "mobileDevOrigins">): string[] {
  return [MOBILE_APP_ORIGIN, ...c.mobileDevOrigins];
}

/** Google when configured; Apple (verified against the app's bundle id) when configured. */
export function socialProviders(c: Pick<AuthConfig, "google" | "apple">) {
  return {
    ...(c.google ? { google: { ...c.google, prompt: "select_account" as const } } : {}),
    ...(c.apple ? { apple: { ...c.apple, appBundleIdentifier: MOBILE_APP_BUNDLE_ID } } : {}),
  };
}

/** Whether the request carries the "Simulate account" cookie (src/lib/admin/simulation-token.ts). */
export function isSimulating(request?: Request): boolean {
  const cookie = request?.headers.get("cookie") ?? "";
  return cookie.split(";").some((part) => part.trim().startsWith(`${SIMULATE_COOKIE}=`));
}

/**
 * Before Better Auth deletes a user (POST /api/auth/delete-user): their workspace, files and logged AI payloads go
 * first (src/lib/account-delete.ts). Refused while an admin simulates an account, since /api/auth stays writable then
 * (src/proxy.ts) and the session is the admin's own.
 */
export async function beforeDeleteUser(user: { id: string; tenantId?: string | null }, request?: Request): Promise<void> {
  if (isSimulating(request)) throw new APIError("FORBIDDEN", { message: "Exit the simulated account first." });
  await deleteAccountData(user.id, user.tenantId ?? null);
}

/** The MCP endpoint, as tokens name it in `aud` and the protected-resource metadata names it in `resource`. */
export const MCP_RESOURCE = mcpResourceUrl(cfg.baseUrl);

export const auth = betterAuth({
  secret: cfg.secret,
  baseURL: cfg.baseUrl,
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: authUsers,
      session: authSessions,
      account: authAccounts,
      verification: authVerifications,
      jwks: authJwks,
      oauthClient: authOauthClients,
      oauthResource: authOauthResources,
      oauthClientResource: authOauthClientResources,
      oauthRefreshToken: authOauthRefreshTokens,
      oauthAccessToken: authOauthAccessTokens,
      oauthConsent: authOauthConsents,
      oauthClientAssertion: authOauthClientAssertions,
    },
  }),
  // The JWT plugin's own session-token endpoint is off: in OAuth mode the only JWTs are the access tokens mcp() signs
  // (Better Auth's JWT docs mark this, and disableSettingJwtHeader below, as required next to an OAuth provider).
  // And Better Auth's own POST /oauth2/delete-consent is off: it deletes the consent only and leaves the app's refresh
  // tokens live. Disconnecting goes through POST /api/connections/disconnect (src/lib/mcp/connections.ts), which also
  // revokes the tokens and deletes the unexchanged codes.
  disabledPaths: ["/token", "/oauth2/delete-consent"],
  trustedOrigins: trustedOrigins(cfg),
  socialProviders: socialProviders(cfg),
  // One person, one account (auth_users.tenant_id is unique): signing in with Google or Apple under the same verified
  // email joins the existing user instead of making a second one.
  account: { accountLinking: { enabled: true, trustedProviders: ["google", "apple"] } },
  // A cancelled or failed sign-in (?error=access_denied, state_mismatch, ...) lands on the landing page, which says so in
  // plain words (src/lib/sign-in-error.ts), instead of Better Auth's developer error page at /api/auth/error. The web
  // sign-ins pass their own errorCallbackURL to keep `?next=`; this covers the rest (an unreadable state, the app).
  onAPIError: { errorURL: SIGN_IN_ERROR_URL },
  // The caller's address for Better Auth (its rate limiter, sessions' ipAddress): Railway's edge sets X-Real-IP, the
  // one header its docs name for the client IP (https://docs.railway.com/networking/public-networking/specs-and-limits).
  // Without this Better Auth reads X-Forwarded-For and, finding more than one hop and no trusted proxies, no address at
  // all: every caller of a path then shares one bucket (all sign-ins at 3 per 10 s for the whole site, all token calls
  // at 20 a minute). Outside production, with no header, it falls back to 127.0.0.1 itself.
  advanced: { ipAddress: { ipAddressHeaders: ["x-real-ip"] } },
  // Better Auth's built-in limiter is on in production (NODE_ENV), counting per IP in each process's memory, with the
  // OAuth provider's per-path rules on top of its defaults. Three of those are switched off; the rest stand:
  //  - /oauth2/token (20 a minute per IP): Claude's and ChatGPT's servers refresh every user's tokens from their own
  //    shared egress addresses, so a per-IP cap throttles all their users at once. Codes are single-use with PKCE and
  //    refresh tokens are long random values stored hashed, so there is nothing to brute-force; first-sight client
  //    discovery on this path is limited by the MCP guards (src/lib/mcp/auth-plugin.ts).
  //  - /oauth2/register (5 a minute per IP): limited by the MCP guards per IP in Postgres, shared by every replica.
  //  - /oauth2/revoke (30 a minute per IP): AI providers revoke from the same shared egress; revoking is harmless.
  // /oauth2/authorize (30 a minute per IP) stays: a person's browser calls it, from their own address. Memory storage
  // stays too: Better Auth's database storage would write a row on every auth request (its default rule covers every
  // path), the abuse-sensitive OAuth paths are limited in Postgres by the guards, and the remaining built-in limits
  // (sign-in, authorize) are coarse enough to hold per replica.
  rateLimit: { customRules: { "/oauth2/token": false, "/oauth2/register": false, "/oauth2/revoke": false } },
  user: {
    additionalFields: {
      // Set only by admit() (src/lib/prerelease-pass.ts: POST /api/prerelease/pass, GET /api/prerelease/claim), never from client input.
      prereleaseAt: { type: "date", required: false, input: false },
      // Set only by scripts/admin-grant.ts and the workspace setup (src/lib/db/tenant.ts), never from client input.
      role: { type: "string", required: false, input: false, defaultValue: "user" },
      tenantId: { type: "string", required: false, input: false },
      // Set only by POST /api/me/consent (src/lib/consent.ts), never from client input.
      aiConsentAt: { type: "date", required: false, input: false },
      // Set only by POST /api/me/tour and /api/me/expenses-offer (src/lib/seen-once.ts), never from client input.
      tourSeenAt: { type: "date", required: false, input: false },
      expensesOfferedAt: { type: "date", required: false, input: false },
    },
    // The app's "Delete account" (authClient.deleteUser()); a social-only user needs a fresh session (sign in again).
    deleteUser: { enabled: true, beforeDelete: beforeDeleteUser },
  },
  // expo(): lets the app's requests through the origin check (expo-origin header) and hands the session cookie back
  // to the storelah:// redirect. nextCookies() must stay last.
  plugins: [
    expo(),
    jwt({ disableSettingJwtHeader: true }),
    mcp({
      resource: MCP_RESOURCE,
      // Public pages, outside the (app) gate (src/app/(marketing)/connect): sign in, then allow the client.
      loginPage: CONNECT_LOGIN_PAGE,
      consentPage: CONNECT_CONSENT_PAGE,
      scopes: OAUTH_SCOPES,
      // No client_credentials: every token acts for a person who signed in, never for a client on its own.
      grantTypes: ["authorization_code", "refresh_token"],
      // DCR for the clients without a metadata document; "infer" lets one that omits application_type (Cursor, older
      // Claude Code) register its loopback or custom-scheme callback, which the "web" default refuses.
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      clientRegistrationDefaultApplicationType: "infer",
    }),
    // The fetch transport resolves the document's host once, refuses private addresses, never follows a redirect and
    // prefers IPv4 (src/lib/mcp/cimd-fetch.ts says why).
    guardedCimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
    // Per-IP limits on registration and first-sight client discovery, and the stale-refresh refusal, on Better Auth's
    // own parsed input (src/lib/mcp/auth-plugin.ts).
    mcpAuthGuards(),
    nextCookies(),
  ],
});

export type Session = typeof auth.$Infer.Session;
