/**
 * Optimistic gate: only "/" is public during the pre-release. Requests without
 * a session cookie are turned away here; the real check (session + pre-release
 * code) runs on the server in src/lib/access.ts.
 */
import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

const PUBLIC_API = ["/api/auth", "/api/health", "/api/prerelease"];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (PUBLIC_API.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();
  if (getSessionCookie(request)) return NextResponse.next();
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  return NextResponse.redirect(new URL("/", request.url));
}

export const config = {
  // Everything except the home page and static assets.
  matcher: ["/apps/:path*", "/logs/:path*", "/profile/:path*", "/docs/:path*", "/api/:path*"],
};
