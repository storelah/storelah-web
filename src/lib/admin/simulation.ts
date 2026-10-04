/**
 * Server side of "Simulate account": turns the signed cookie into "who is this request acting as", re-checking
 * everything a cookie cannot prove on its own. Used by getAccess() (src/lib/access.ts) on every request.
 */
import { inArray } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { env } from "@/lib/env";
import { SIMULATE_COOKIE, SIMULATE_TTL_MS, createSimulationToken, sessionMatches, verifySimulationToken } from "./simulation-token";

export type SimulatedUser = { id: string; name: string; email: string; image: string | null; admitted: boolean };
export type Simulation = { adminId: string; adminName: string; expiresAt: Date };

const secret = () => env.auth().secret;

/** Cookie attributes: httpOnly (no script can read or copy it), sameSite strict (no cross-site request carries it). */
function cookieOptions(maxAgeSeconds: number) {
  return { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict" as const, path: "/", maxAge: maxAgeSeconds };
}

/** Starts a simulation: signs a token bound to this admin's session and sets it. Route handlers only. */
export async function setSimulationCookie(input: { adminId: string; targetId: string; sessionId: string }) {
  const { token, expiresAt } = createSimulationToken(input, secret());
  (await cookies()).set(SIMULATE_COOKIE, token, cookieOptions(Math.floor(SIMULATE_TTL_MS / 1000)));
  return new Date(expiresAt);
}

/** Ends a simulation. Throws in a Server Component render (cookies are read-only there), so callers that may run in one use clearSimulationCookieQuietly. */
export async function clearSimulationCookie() {
  (await cookies()).set(SIMULATE_COOKIE, "", cookieOptions(0));
}

async function clearSimulationCookieQuietly() {
  try {
    await clearSimulationCookie();
  } catch {
    // A page render cannot change cookies. The cookie stays inert (it fails these checks every time) and the
    // banner offers to clear it; the proxy also drops it once its signature or expiry fails.
  }
}

/** The raw, still-unverified token, for the DELETE route's audit row. */
export async function readSimulationClaims() {
  const raw = (await cookies()).get(SIMULATE_COOKIE)?.value;
  if (!raw) return null;
  const v = verifySimulationToken(raw, secret());
  return v.ok ? v.claims : null;
}

/**
 * The user this request should act as, or null to act as the signed-in user. Every condition must hold, checked
 * against the database rather than the cookie: the signature and expiry are good, the token names THIS session's
 * user as the admin and was issued for THIS session, that user is still an admitted admin right now, and the target
 * exists and is someone else. Any failure clears the cookie where possible and falls back to the real user.
 */
export async function resolveSimulation(session: { userId: string; sessionId: string }): Promise<{ target: SimulatedUser; simulation: Simulation } | null> {
  let raw: string | undefined;
  try {
    raw = (await cookies()).get(SIMULATE_COOKIE)?.value;
  } catch {
    return null;
  }
  if (!raw) return null;

  const v = verifySimulationToken(raw, secret());
  const claims = v.ok ? v.claims : null;
  if (!claims || claims.adminId !== session.userId || !sessionMatches(claims, session.sessionId) || claims.targetId === claims.adminId) {
    await clearSimulationCookieQuietly();
    return null;
  }

  const rows = await db
    .select({ id: t.authUsers.id, name: t.authUsers.name, email: t.authUsers.email, image: t.authUsers.image, role: t.authUsers.role, prereleaseAt: t.authUsers.prereleaseAt })
    .from(t.authUsers)
    .where(inArray(t.authUsers.id, [claims.adminId, claims.targetId]));
  const admin = rows.find((r) => r.id === claims.adminId);
  const target = rows.find((r) => r.id === claims.targetId);
  if (!admin || admin.role !== "admin" || admin.prereleaseAt == null || !target) {
    await clearSimulationCookieQuietly();
    return null;
  }
  return {
    // Admitted regardless of the target's own state, so the admin sees the app (an empty workspace for someone
    // still at the pre-release gate) rather than being bounced to the public page.
    target: { id: target.id, name: target.name, email: target.email, image: target.image, admitted: true },
    simulation: { adminId: admin.id, adminName: admin.name, expiresAt: new Date(claims.expiresAt) },
  };
}

/** Whole minutes left in a simulation, at least 1 while it lasts, for the banner. */
export function minutesLeft(simulation: Simulation) {
  return Math.max(1, Math.ceil((simulation.expiresAt.getTime() - Date.now()) / 60_000));
}
