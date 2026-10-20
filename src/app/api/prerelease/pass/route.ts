/**
 * POST { code } from the landing page's hidden unlock (hold the wordmark). Public (under /api/prerelease in
 * PUBLIC_API, src/proxy.ts). Right code: a signed-in user is admitted at once ({ next: "/build" }; the page goes on to
 * its own `?next=` if it has one); anyone else gets the short-lived pass cookie and { next: "signin" }, and Google
 * sign-in returns to /api/prerelease/claim.
 * Wrong codes are limited per IP (5 per 10 minutes), as the code is short.
 */
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { admit, codeMatches, makePass, PASS_COOKIE, PASS_TTL_MS } from "@/lib/prerelease-pass";
import { jsonObject } from "@/lib/route-checks";

const WINDOW_MS = 10 * 60 * 1000;
const MAX_TRIES = 5;
/** Per-IP wrong-code counter. In memory: enough for one instance during the pre-release. */
const tries = new Map<string, { count: number; since: number }>();

/** x-real-ip when the platform sets it, else the LAST x-forwarded-for hop (the first can be spoofed by the client). */
function clientIp(req: Request) {
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real;
  return req.headers.get("x-forwarded-for")?.split(",").map((h) => h.trim()).filter(Boolean).at(-1) || "unknown";
}

export async function POST(req: Request) {
  const ip = clientIp(req);
  const now = Date.now();
  if (tries.size > 10_000) for (const [k, v] of tries) if (now - v.since >= WINDOW_MS) tries.delete(k);
  const t = tries.get(ip);
  if (t && now - t.since < WINDOW_MS && t.count >= MAX_TRIES) {
    return NextResponse.json({ error: "Too many tries. Wait a few minutes." }, { status: 429 });
  }

  const { code } = ((await jsonObject(req)) ?? {}) as { code?: unknown };
  if (!codeMatches(code)) {
    const fresh = !t || now - t.since >= WINDOW_MS;
    tries.set(ip, { count: fresh ? 1 : t.count + 1, since: fresh ? now : t.since });
    return NextResponse.json({ error: "That code isn't right." }, { status: 400 });
  }
  tries.delete(ip);

  const session = await auth.api.getSession({ headers: await headers() });
  if (session) {
    await admit(session.user.id);
    return NextResponse.json({ ok: true, next: "/build" });
  }
  const res = NextResponse.json({ ok: true, next: "signin" });
  res.cookies.set(PASS_COOKIE, makePass(now), {
    path: "/api/prerelease",
    maxAge: PASS_TTL_MS / 1000,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
  return res;
}
