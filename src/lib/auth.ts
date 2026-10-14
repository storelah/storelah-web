/**
 * Better Auth: Google sign-in (web and the mobile app), plus Sign in with Apple for the iOS app when configured.
 * Sessions live in Postgres (auth_* tables) and are read with `auth.api.getSession({ headers })` on the server.
 */
import { expo } from "@better-auth/expo";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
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
  user: {
    additionalFields: {
      // Set only by admit() (src/lib/prerelease-pass.ts: POST /api/prerelease/pass, GET /api/prerelease/claim), never from client input.
      prereleaseAt: { type: "date", required: false, input: false },
      // Set only by scripts/admin-grant.ts and the workspace setup (src/lib/db/tenant.ts), never from client input.
      role: { type: "string", required: false, input: false, defaultValue: "user" },
      tenantId: { type: "string", required: false, input: false },
    },
  },
  // expo(): lets the app's requests through the origin check (expo-origin header) and hands the session cookie back
  // to the storelah:// redirect. nextCookies() must stay last.
  plugins: [expo(), nextCookies()],
});

export type Session = typeof auth.$Infer.Session;
