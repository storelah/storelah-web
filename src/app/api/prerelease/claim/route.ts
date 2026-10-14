/**
 * GET: where Google sign-in returns after the landing page's unlock. With a session and a valid pass cookie
 * (src/lib/prerelease-pass.ts) the user is admitted; the pass is dropped either way. Signed in, it ends on `?next=`
 * (the app page the gate sent them from, when it is a safe same-origin path: src/lib/next-path.ts), else /build;
 * without a pass the app's gate sends them back to the landing page for the code. Without a session, the landing page.
 */
import { headers } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { env } from "@/lib/env";
import { gateHref, safeNext } from "@/lib/next-path";
import { admit, PASS_COOKIE, validPass } from "@/lib/prerelease-pass";

export async function GET(req: NextRequest) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (session && validPass(req.cookies.get(PASS_COOKIE)?.value)) await admit(session.user.id);
  const next = req.nextUrl.searchParams.get("next");
  const to = session ? (safeNext(next) ?? "/build") : gateHref(next);
  // The public origin, not req.url: behind Railway that is the bind address (`next start -H ::`, PORT 8080), so it read https://[::]:8080.
  const res = NextResponse.redirect(new URL(to, env.publicBaseUrl()));
  res.cookies.set(PASS_COOKIE, "", { path: "/api/prerelease", maxAge: 0, httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
  return res;
}
