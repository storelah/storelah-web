import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { admit, codeMatches } from "@/lib/prerelease-pass";

const WINDOW_MS = 10 * 60 * 1000;
const MAX_TRIES = 5;
/** Per-user wrong-code counter. In memory: enough for one instance during the pre-release. */
const tries = new Map<string, { count: number; since: number }>();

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
  if (!codeMatches(code)) {
    const fresh = !t || now - t.since >= WINDOW_MS;
    tries.set(session.user.id, { count: fresh ? 1 : t.count + 1, since: fresh ? now : t.since });
    return NextResponse.json({ error: "That code isn't right." }, { status: 400 });
  }

  tries.delete(session.user.id);
  await admit(session.user.id);
  return NextResponse.json({ ok: true });
}
