/**
 * Better Auth: Google sign-in (web and the mobile app), plus Sign in with Apple for the iOS app when configured.
 * Sessions live in Postgres (auth_* tables) and are read with `auth.api.getSession({ headers })` on the server.
 */
import { expo } from "@better-auth/expo";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { deleteAccountData } from "@/lib/account-delete";
import { SIMULATE_COOKIE } from "@/lib/admin/simulation-token";
import { db } from "@/lib/db/client";
import { authAccounts, authSessions, authUsers, authVerifications } from "@/lib/db/schema";
import { env } from "@/lib/env";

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

export const auth = betterAuth({
  secret: cfg.secret,
  baseURL: cfg.baseUrl,
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: { user: authUsers, session: authSessions, account: authAccounts, verification: authVerifications },
  }),
  trustedOrigins: trustedOrigins(cfg),
  socialProviders: socialProviders(cfg),
  // One person, one account (auth_users.tenant_id is unique): signing in with Google or Apple under the same verified
  // email joins the existing user instead of making a second one.
  account: { accountLinking: { enabled: true, trustedProviders: ["google", "apple"] } },
  // A cancelled or failed sign-in (?error=access_denied, state_mismatch, ...) lands on the landing page, which says so in
  // plain words (src/lib/sign-in-error.ts), instead of Better Auth's developer error page at /api/auth/error. The web
  // sign-ins pass their own errorCallbackURL to keep `?next=`; this covers the rest (an unreadable state, the app).
  onAPIError: { errorURL: SIGN_IN_ERROR_URL },
  user: {
    additionalFields: {
      // Set only by admit() (src/lib/prerelease-pass.ts: POST /api/prerelease/pass, GET /api/prerelease/claim), never from client input.
      prereleaseAt: { type: "date", required: false, input: false },
      // Set only by scripts/admin-grant.ts and the workspace setup (src/lib/db/tenant.ts), never from client input.
      role: { type: "string", required: false, input: false, defaultValue: "user" },
      tenantId: { type: "string", required: false, input: false },
      // Set only by POST /api/me/consent (src/lib/consent.ts), never from client input.
      aiConsentAt: { type: "date", required: false, input: false },
    },
    // The app's "Delete account" (authClient.deleteUser()); a social-only user needs a fresh session (sign in again).
    deleteUser: { enabled: true, beforeDelete: beforeDeleteUser },
  },
  // expo(): lets the app's requests through the origin check (expo-origin header) and hands the session cookie back
  // to the storelah:// redirect. nextCookies() must stay last.
  plugins: [expo(), nextCookies()],
});

export type Session = typeof auth.$Infer.Session;
