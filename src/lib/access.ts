/**
 * Who may use the app: a Google sign-in plus the pre-release code (src/lib/prerelease-pass.ts) while the gate is on
 * (env.prereleaseGate, PRERELEASE_GATE). The landing page and the marketing pages are public; every app page needs
 * both (the (app) layout calls requirePageAccess(), which sends anyone else to the landing page to enter the code),
 * and so does every API call (guardApi()).
 *
 * While an admin simulates another account (src/lib/admin/simulation.ts), getAccess() returns that TARGET user, so
 * every page and tenant lookup shows exactly what they would see, with `simulation` set. Such a request is
 * read-only: requireAccess()/guardApi() refuse anything that could write, the proxy refuses non-GET API calls, and
 * withTenant() opens read-only transactions. Admin checks always use the REAL signed-in user and refuse outright
 * while a simulation is on.
 */
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { cache } from "react";
import { PRERELEASE_MESSAGE, SIGN_IN_MESSAGE } from "@storelah/shared/api/errors";
import { resolveSimulation, type Simulation } from "@/lib/admin/simulation";
import { isWriteRequest } from "@/lib/admin/simulation-request";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { env } from "@/lib/env";
import { isAdmitted } from "@/lib/me";
import { gateHref, PATH_HEADER } from "@/lib/next-path";

export type { Simulation };

export type Access =
  | { signedIn: false }
  | {
      signedIn: true;
      admitted: boolean;
      userId: string;
      name: string;
      email: string;
      image: string | null;
      role: t.UserRole;
      /** When this user agreed to AI processing (POST /api/me/consent); null or absent = not yet. */
      aiConsentAt?: Date | string | null;
      /** When this user finished the phone's first-open tour (POST /api/me/tour); null or absent = not yet. */
      tourSeenAt?: Date | string | null;
      /** When this user answered the phone's "Set up Expenses" popup (POST /api/me/expenses-offer); null or absent = not yet. */
      expensesOfferedAt?: Date | string | null;
      /** Set while an admin views this user's account read-only; the fields above are then the TARGET user's. */
      simulation?: Simulation;
    };

/** The real signed-in user and their session, ignoring any simulation. */
const realSession = cache(async () => auth.api.getSession({ headers: await headers() }));

/** Cached per render, as the layout, the page and the tenant lookup all ask in one request. */
export const getAccess = cache(async (): Promise<Access> => {
  const session = await realSession();
  if (!session) return { signedIn: false };
  const u = session.user as typeof session.user & { prereleaseAt?: Date | string | null; role?: string | null; aiConsentAt?: Date | string | null; tourSeenAt?: Date | string | null; expensesOfferedAt?: Date | string | null };
  const sim = await resolveSimulation({ userId: u.id, sessionId: session.session.id });
  if (sim) {
    const { target, simulation } = sim;
    return { signedIn: true, admitted: target.admitted, userId: target.id, name: target.name, email: target.email, image: target.image, role: "user", simulation };
  }
  return { signedIn: true, admitted: isAdmitted(u.prereleaseAt, env.prereleaseGate()), userId: u.id, name: u.name, email: u.email, image: u.image ?? null, role: u.role === "admin" ? "admin" : "user", aiConsentAt: u.aiConsentAt ?? null, tourSeenAt: u.tourSeenAt ?? null, expensesOfferedAt: u.expensesOfferedAt ?? null };
});

export const READ_ONLY_MESSAGE = "Read-only while simulating an account.";

export class AccessDenied extends Error {
  constructor(
    readonly status: 401 | 403,
    message?: string,
  ) {
    super(message ?? (status === 401 ? SIGN_IN_MESSAGE : PRERELEASE_MESSAGE));
  }
}

async function admitted(strictWrites: boolean, realMethod?: string) {
  const access = await getAccess();
  if (!access.signedIn) throw new AccessDenied(401);
  if (!access.admitted) throw new AccessDenied(403);
  if (access.simulation && (await isWriteRequest(strictWrites, realMethod))) throw new AccessDenied(403, READ_ONLY_MESSAGE);
  return access;
}

/**
 * For route handlers and server code: throws AccessDenied unless signed in and admitted. While simulating it also
 * refuses a request that could write (a non-GET method or a server action).
 */
export async function requireAccess() {
  return admitted(false);
}

/**
 * The gate on every app page: the member, or a redirect to the landing page for anyone not signed in or without the
 * pre-release code, carrying the page they asked for (stamped by the proxy) so they come back to it once in. An admin
 * simulating an account passes: the target counts as admitted. The (app) layout calls it, and so must every page
 * (agent/tests/page-gate.test.ts): a layout does not render again on a client-side navigation, so a session that ended
 * meanwhile would otherwise reach the page as no one and show it empty.
 */
export async function requirePageAccess(): Promise<Extract<Access, { signedIn: true }>> {
  const access = await getAccess();
  if (!access.signedIn || !access.admitted) redirect(gateHref((await headers()).get(PATH_HEADER)));
  return access;
}

/**
 * The member, or null, for code that runs behind a page's gate or answers a non-member quietly (a server action that
 * returns null, the template gallery's reader). Never a page's own gate: pages call requirePageAccess().
 */
export async function pageMember(): Promise<Extract<Access, { signedIn: true }> | null> {
  const access = await getAccess();
  return access.signedIn && access.admitted ? access : null;
}

/**
 * For route handlers: a 401/403 response to return, or null when the caller may proceed. Every API route calls it
 * first, so this is where a simulated session is made read-only for all of them: unless the proxy stamped a GET,
 * HEAD or OPTIONS method on the request, it is refused (a missing stamp counts as a write, failing closed). A route
 * the proxy does not run on (POST /api/capture, see src/proxy.ts) passes its request instead: its real method is
 * used, since nothing overwrote a stamp the browser may have sent.
 */
export async function guardApi(req?: Request): Promise<NextResponse | null> {
  try {
    await admitted(true, req?.method);
    return null;
  } catch (e) {
    if (e instanceof AccessDenied) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}

/**
 * The role as stored now. Admin checks read it from the database on every call instead of trusting the session, so a
 * revoked admin loses access at once (pnpm admin:grant <email> --revoke).
 */
async function storedRole(userId: string): Promise<t.UserRole> {
  const [row] = await db.select({ role: t.authUsers.role }).from(t.authUsers).where(eq(t.authUsers.id, userId)).limit(1);
  return row?.role === "admin" ? "admin" : "user";
}

/** The real signed-in user when they are an admitted admin and NOT simulating anyone, else null. */
async function realAdmin() {
  const access = await getAccess();
  // While simulating, access is the target user: the admin area is closed until the admin exits, so nothing an
  // admin can do is ever done "as" someone else and a simulated view never shows admin-only data.
  if (!access.signedIn || !access.admitted || access.simulation) return null;
  if ((await storedRole(access.userId)) !== "admin") return null;
  return { ...access, role: "admin" as const };
}

/** For admin route handlers and server code: throws AccessDenied unless signed in, admitted, an admin and not simulating. */
export async function requireAdmin() {
  const access = await getAccess();
  if (!access.signedIn) throw new AccessDenied(401);
  if (access.simulation) throw new AccessDenied(403, "Exit the simulated account first.");
  const admin = await realAdmin();
  if (!admin) throw new AccessDenied(403, "Admins only.");
  return admin;
}

/** For admin pages: anyone else (and an admin mid-simulation) gets a 404, so the admin area does not reveal that it exists. */
export async function requireAdminPage() {
  const admin = await realAdmin();
  if (!admin) notFound();
  return admin;
}

/** For admin route handlers: a 401/403 response to return, or null when the caller is an admin. */
export async function guardAdminApi(): Promise<NextResponse | null> {
  try {
    await requireAdmin();
    return null;
  } catch (e) {
    if (e instanceof AccessDenied) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}

/** The real signed-in session (user id + session id), ignoring any simulation. For the simulate route only. */
export async function currentSessionIds() {
  const session = await realSession();
  return session ? { userId: session.user.id, sessionId: session.session.id, name: session.user.name } : null;
}
