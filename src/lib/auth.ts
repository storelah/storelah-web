/**
 * Better Auth: Google sign-in only. Sessions live in Postgres (auth_* tables)
 * and are read with `auth.api.getSession({ headers })` on the server.
 */
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { db } from "@/lib/db/client";
import { authAccounts, authSessions, authUsers, authVerifications } from "@/lib/db/schema";
import { env } from "@/lib/env";

const cfg = env.auth();
if (!cfg.google) console.warn("[auth] GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET not set: Google sign-in is disabled.");

export const auth = betterAuth({
  secret: cfg.secret,
  baseURL: cfg.baseUrl,
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: { user: authUsers, session: authSessions, account: authAccounts, verification: authVerifications },
  }),
  socialProviders: cfg.google ? { google: { ...cfg.google, prompt: "select_account" } } : {},
  user: {
    additionalFields: {
      // Set only by admit() (src/lib/prerelease-pass.ts: POST /api/prerelease/pass, GET /api/prerelease/claim), never from client input.
      prereleaseAt: { type: "date", required: false, input: false },
      // Set only by scripts/admin-grant.ts and the workspace setup (src/lib/db/tenant.ts), never from client input.
      role: { type: "string", required: false, input: false, defaultValue: "user" },
      tenantId: { type: "string", required: false, input: false },
    },
  },
  plugins: [nextCookies()],
});

export type Session = typeof auth.$Infer.Session;
