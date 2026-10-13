/**
 * Optimistic gate for the API: calls without a session cookie are turned away here; the real check (session +
 * pre-release code) runs on the server in src/lib/access.ts. Pages are open to visitors, who see them empty and are
 * asked to sign in when they try to do something; the pages that are members-only check for themselves.
 *
 * It is also the first of three read-only layers for "Simulate account" (src/lib/admin/simulation.ts): while the
 * simulate cookie is present, any API call that is not GET/HEAD/OPTIONS is refused before it reaches a route,
 * except sign-in/out and ending the simulation. And it stamps the real method on every request (METHOD_HEADER) so
 * guardApi() can apply the same rule inside each route.
 */
import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { env } from "@/lib/env";
import { METHOD_HEADER, SAFE_METHODS, SIMULATE_COOKIE, verifySimulationToken } from "@/lib/admin/simulation-token";

const PUBLIC_API = ["/api/auth", "/api/health", "/api/prerelease", "/api/waitlist"];

const under = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);
/** The app's API and the Payload admin's (/cms-api): same sign-in gate, same read-only rule while simulating. */
const isApi = (pathname: string) => pathname.startsWith("/api/") || pathname.startsWith("/cms-api/");

/** Calls allowed to write while simulating: Better Auth itself (sign-in/out) and ending the simulation. */
function writableWhileSimulating(request: NextRequest) {
  const { pathname } = request.nextUrl;
  return under(pathname, "/api/auth") || (pathname === "/api/admin/simulate" && request.method === "DELETE");
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const simulateCookie = request.cookies.get(SIMULATE_COOKIE)?.value;
  let dropSimulateCookie = false;

  if (simulateCookie !== undefined) {
    // Signing out (or in again) ends a simulation: the token is bound to the old session anyway, this just tidies up.
    // A cookie whose signature or expiry fails is junk; drop it here so it cannot keep the app read-only.
    const secret = process.env.BETTER_AUTH_SECRET;
    const valid = !!secret && verifySimulationToken(simulateCookie, secret).ok;
    if (under(pathname, "/api/auth/sign-out") || under(pathname, "/api/auth/callback") || !valid) {
      dropSimulateCookie = true;
      request.cookies.delete(SIMULATE_COOKIE);
    } else if (isApi(pathname) && !SAFE_METHODS.has(request.method) && !writableWhileSimulating(request)) {
      return NextResponse.json({ error: "Read-only while simulating an account." }, { status: 403 });
    }
  }

  const finish = (response: NextResponse) => {
    if (dropSimulateCookie) response.cookies.set(SIMULATE_COOKIE, "", { path: "/", maxAge: 0, httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production" });
    return response;
  };
  /** Passes the request on with the real method stamped over anything the browser sent in that header. */
  const pass = () => {
    const forwarded = new Headers(request.headers);
    forwarded.set(METHOD_HEADER, request.method);
    return finish(NextResponse.next({ request: { headers: forwarded } }));
  };

  if (PUBLIC_API.some((p) => under(pathname, p))) return pass();
  if (getSessionCookie(request)) return pass();
  if (isApi(pathname)) return finish(NextResponse.json({ error: "Sign in to continue." }, { status: 401 }));
  // The Payload admin stays out of sight for visitors, as before.
  if (under(pathname, "/admin")) return finish(NextResponse.redirect(new URL("/", env.publicBaseUrl())));
  return pass();
}

export const config = {
  // Everything except the landing page, the Build page, static assets and POST /api/capture. Next buffers a proxied
  // request's whole body (up to experimental.proxyClientMaxBodySize, 10 MB) before the route runs, so the capture
  // upload skips the proxy: its route then refuses a caller (guardApi(req): session, pre-release code, read-only
  // while simulating, by the real method), rate-limits, and reads the body with its own 4 MB cap before any of it is
  // buffered (src/lib/ingest/upload.ts). /api/captures/... still goes through here.
  matcher: ["/apps/:path*", "/logs/:path*", "/chats/:path*", "/profile/:path*", "/templates/:path*", "/docs/:path*", "/admin/:path*", "/api/((?!capture/?$).*)", "/cms-api/:path*"],
};
