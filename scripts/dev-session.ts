/**
 * Mints a signed-in Better Auth session for a local test user, without Google: for the mobile smoke test
 * (scripts/smoke-mobile.ts) and the Expo dev client's E2E sign-in (`storelah://dev/session?cookie=…`, read only when
 * EXPO_PUBLIC_E2E=1). Local databases only: it refuses what scripts/local-only.ts refuses, and the dev (5434) and
 * default (5432) Postgres ports, so it runs against the throwaway test database (5499).
 *
 *   pnpm tsx --tsconfig tsconfig.json scripts/dev-session.ts [email] [--not-admitted]
 *
 * The URL, password and database name are never printed.
 */
import "dotenv/config";
import { pathToFileURL } from "node:url";
import { makeSignature } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { assertLocalSeedTarget } from "./local-only";

/** Postgres ports this must never write to: the dev database (5434) and a default local install (5432). */
const REFUSED_PORTS = new Set(["5432", "5434"]);

/** Exits before anything is written when DATABASE_URL is not local, or is on a refused port. */
export function assertTestDatabase(script: string): void {
  assertLocalSeedTarget(script);
  let port = "";
  try {
    port = new URL(process.env.DATABASE_URL ?? "").port || "5432";
  } catch {
    port = "";
  }
  if (!port || REFUSED_PORTS.has(port)) {
    console.error(`${script}: refusing to run: DATABASE_URL is on port ${port || "(unknown)"}; use the test database (5499).`);
    process.exit(1);
  }
}

export type DevSession = { userId: string; cookieHeader: string; token: string };

/**
 * Upserts the user `email` (admitted past the pre-release gate unless `admitted: false`), opens a session for them and
 * returns the signed session cookie as a Cookie header, checked with auth.api.getSession.
 */
export async function mintSession(opts: { email?: string; admitted?: boolean } = {}): Promise<DevSession> {
  const email = opts.email ?? "dev-session@storelah.test";
  const admitted = opts.admitted ?? true;
  const ctx = await auth.$context;
  const prereleaseAt = admitted ? new Date() : null;
  const [existing] = await db.select({ id: t.authUsers.id }).from(t.authUsers).where(eq(t.authUsers.email, email)).limit(1);
  let userId = existing?.id;
  if (userId) {
    await db.update(t.authUsers).set({ prereleaseAt, updatedAt: new Date() }).where(eq(t.authUsers.id, userId));
  } else {
    userId = `dev-${crypto.randomUUID()}`;
    await db.insert(t.authUsers).values({ id: userId, name: email.split("@")[0], email, emailVerified: true, prereleaseAt });
  }
  const session = await ctx.internalAdapter.createSession(userId);
  if (!session) throw new Error("createSession returned nothing");
  const token = session.token;
  const signed = `${token}.${await makeSignature(token, ctx.secret)}`;
  const cookieHeader = `${ctx.authCookies.sessionToken.name}=${encodeURIComponent(signed)}`;
  const check = await auth.api.getSession({ headers: new Headers({ cookie: cookieHeader }) });
  if (check?.user.id !== userId) throw new Error("the minted cookie does not read back as the user's session");
  return { userId, cookieHeader, token };
}

async function main() {
  assertTestDatabase("dev-session");
  const args = process.argv.slice(2);
  const email = args.find((a) => !a.startsWith("--"));
  const { cookieHeader } = await mintSession({ email, admitted: !args.includes("--not-admitted") });
  console.log(`storelah://dev/session?cookie=${encodeURIComponent(cookieHeader)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .catch((e) => {
      console.error(`dev-session: ${(e as Error).message}`);
      process.exitCode = 1;
    })
    .finally(async () => (await import("@/lib/db/client")).pool.end());
}
