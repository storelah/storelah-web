/**
 * GET: where Google sign-in returns after the landing page's unlock. With a session and a valid pass cookie
 * (src/lib/prerelease-pass.ts) the user is admitted; the pass is dropped either way. Always ends on /build: without
 * a pass the in-app code card is still there.
 */
import { headers } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { admit, PASS_COOKIE, validPass } from "@/lib/prerelease-pass";

export async function GET(req: NextRequest) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (session && validPass(req.cookies.get(PASS_COOKIE)?.value)) await admit(session.user.id);
  const res = NextResponse.redirect(new URL(session ? "/build" : "/", req.url));
  res.cookies.set(PASS_COOKIE, "", { path: "/api/prerelease", maxAge: 0, httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
  return res;
}
