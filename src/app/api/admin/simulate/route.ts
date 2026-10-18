import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { SIGN_IN_MESSAGE } from "@storelah/shared/api/errors";
import { currentSessionIds, guardAdminApi } from "@/lib/access";
import { writeAudit } from "@/lib/admin/audit";
import { clearSimulationCookie, readSimulationClaims, setSimulationCookie } from "@/lib/admin/simulation";
import { db } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { jsonObject } from "@/lib/route-checks";

/** Starts are rare and audited; a cap per admin stops a script from flooding the audit trail. In memory: one instance. */
const WINDOW_MS = 10 * 60 * 1000;
const MAX_STARTS = 20;
const starts = new Map<string, number[]>();

function tooMany(adminId: string, now: number) {
  const recent = (starts.get(adminId) ?? []).filter((at) => now - at < WINDOW_MS);
  starts.set(adminId, recent);
  return recent.length >= MAX_STARTS;
}

/**
 * POST { userId, reason } -> starts a read-only simulation of that user's account for 30 minutes (admins only).
 * The cookie is bound to the admin's current session (src/lib/admin/simulation-token.ts); the start is audited
 * with the reason, address and browser.
 */
export async function POST(req: Request) {
  const denied = await guardAdminApi();
  if (denied) return denied;
  const me = await currentSessionIds();
  if (!me) return NextResponse.json({ error: SIGN_IN_MESSAGE }, { status: 401 });

  const body = ((await jsonObject(req)) ?? {}) as { userId?: unknown; reason?: unknown };
  const userId = typeof body.userId === "string" ? body.userId : "";
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  if (!userId) return NextResponse.json({ error: "Choose a user." }, { status: 400 });
  if (reason.length < 3) return NextResponse.json({ error: "Say why you are opening this account." }, { status: 400 });
  if (userId === me.userId) return NextResponse.json({ error: "You cannot simulate your own account." }, { status: 400 });

  const [target] = await db.select({ id: t.authUsers.id }).from(t.authUsers).where(eq(t.authUsers.id, userId)).limit(1);
  if (!target) return NextResponse.json({ error: "No such user." }, { status: 404 });

  const now = Date.now();
  if (tooMany(me.userId, now)) return NextResponse.json({ error: "Too many simulations started. Wait a few minutes." }, { status: 429 });
  starts.get(me.userId)!.push(now);

  // Audit first: if the trail cannot be written, the simulation does not start.
  await writeAudit({ adminId: me.userId, action: "simulate_start", targetUserId: target.id, detail: { reason } });
  const expiresAt = await setSimulationCookie({ adminId: me.userId, targetId: target.id, sessionId: me.sessionId });
  return NextResponse.json({ ok: true, expiresAt: expiresAt.toISOString(), redirect: "/build" });
}

/**
 * DELETE -> ends the simulation. Always clears the cookie, for anyone, so a stale one can never trap a browser in
 * read-only mode. Audited when the cookie was a genuine token issued to the signed-in user.
 */
export async function DELETE() {
  const [claims, me] = await Promise.all([readSimulationClaims(), currentSessionIds()]);
  await clearSimulationCookie();
  if (claims && me && claims.adminId === me.userId) {
    await writeAudit({ adminId: me.userId, action: "simulate_end", targetUserId: claims.targetId, detail: { startedAt: new Date(claims.issuedAt).toISOString() } });
  }
  return NextResponse.json({ ok: true });
}
