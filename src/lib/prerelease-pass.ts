/**
 * Server side of the pre-release code (PRERELEASE_CODE). Two ways in, one code:
 * - in the app, after Google sign-in (POST /api/prerelease admits the signed-in user);
 * - on the landing page, before sign-in: holding the wordmark opens a code box; POST /api/prerelease/pass checks the
 *   code and leaves a short-lived signed pass cookie, Google sign-in returns to GET /api/prerelease/claim, which admits
 *   the new session's user and drops the pass.
 * The pass is `<expiry ms>.<HMAC>` under a key derived from BETTER_AUTH_SECRET, httpOnly, 15 minutes.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { authUsers } from "@/lib/db/schema";
import { env } from "@/lib/env";

export const PASS_COOKIE = "storelah_prerelease_pass";
export const PASS_TTL_MS = 15 * 60 * 1000;

function same(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** True when `code` is the pre-release code (spaces ignored). */
export const codeMatches = (code: unknown) => typeof code === "string" && same(code.replace(/\s+/g, ""), env.prereleaseCode().trim());

const passKey = () => createHmac("sha256", env.auth().secret).update("storelah:prerelease-pass:v1").digest();
const sign = (expires: number) => createHmac("sha256", passKey()).update(String(expires)).digest("base64url");

export function makePass(now = Date.now()) {
  const expires = now + PASS_TTL_MS;
  return `${expires}.${sign(expires)}`;
}

export function validPass(value: string | undefined, now = Date.now()) {
  if (!value) return false;
  const [exp, sig] = value.split(".");
  const expires = Number(exp);
  return Number.isSafeInteger(expires) && expires > now && !!sig && same(sig, sign(expires));
}

/** Admits a user: they entered the code. */
export async function admit(userId: string) {
  await db.update(authUsers).set({ prereleaseAt: new Date(), updatedAt: new Date() }).where(eq(authUsers.id, userId));
}
