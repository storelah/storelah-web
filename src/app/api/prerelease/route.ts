import { timingSafeEqual } from "node:crypto";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db/client";
import { authUsers } from "@/lib/db/schema";
import { env } from "@/lib/env";

const WINDOW_MS = 10 * 60 * 1000;
const MAX_TRIES = 5;
/** Per-user wrong-code counter. In memory: enough for one instance during the pre-release. */
const tries = new Map<string, { count: number; since: number }>();

function same(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** POST { code } -> admits the signed-in user once the code matches PRERELEASE_CODE. */
export async function POST(req: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const now = Date.now();
  const t = tries.get(session.user.id);
  if (t && now - t.since < WINDOW_MS && t.count >= MAX_TRIES) {
    return NextResponse.json({ error: "Too many tries. Wait a few minutes." }, { status: 429 });
  }

  const { code } = (await req.json().catch(() => ({}))) as { code?: string };
  if (!code || !same(code.trim(), env.prereleaseCode())) {
    const fresh = !t || now - t.since >= WINDOW_MS;
    tries.set(session.user.id, { count: fresh ? 1 : t.count + 1, since: fresh ? now : t.since });
    return NextResponse.json({ error: "That code isn't right." }, { status: 400 });
  }

  tries.delete(session.user.id);
  await db.update(authUsers).set({ prereleaseAt: new Date(), updatedAt: new Date() }).where(eq(authUsers.id, session.user.id));
  return NextResponse.json({ ok: true });
}
