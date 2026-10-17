/**
 * Optimistic gate for the app's pages and API: without a session cookie an API call gets a 401 and an app page
 * (/apps, /build, /notifications, …) is sent to the landing page ("/?next=<the page>", src/lib/next-path.ts), where the
 * pre-release code is entered. The real check (session + pre-release code) runs on the server in src/lib/access.ts:
 * the (app) layout redirects the same way (requirePageAccess) and every API route calls guardApi(). The landing page
 * and the marketing pages are not matched, so they stay public.
 *
 * It is also the first of three read-only layers for "Simulate account" (src/lib/admin/simulation.ts): while the
 * simulate cookie is present, any API call that is not GET/HEAD/OPTIONS is refused before it reaches a route,
 * except sign-in/out and ending the simulation. And it stamps the real method on every request (METHOD_HEADER) so
 * guardApi() can apply the same rule inside each route.
 */
import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { SIGN_IN_MESSAGE } from "@storelah/shared/api/errors";
import { env } from "@/lib/env";
import { METHOD_HEADER, SAFE_METHODS, SIMULATE_COOKIE, verifySimulationToken } from "@/lib/admin/simulation-token";
import { gateHref, PATH_HEADER } from "@/lib/next-path";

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
  /**
   * Passes the request on with the real method, and the page it asked for, stamped over anything the browser sent in
   * those headers (the (app) layout's gate names that page as the one to come back to).
   */
  const pass = () => {
    const forwarded = new Headers(request.headers);
    forwarded.set(METHOD_HEADER, request.method);
    forwarded.set(PATH_HEADER, pathname + request.nextUrl.search);
    return finish(NextResponse.next({ request: { headers: forwarded } }));
  };

  if (PUBLIC_API.some((p) => under(pathname, p))) return pass();
  if (getSessionCookie(request)) return pass();
  if (isApi(pathname)) return finish(NextResponse.json({ error: SIGN_IN_MESSAGE }, { status: 401 }));
  // The Payload admin stays out of sight for visitors, as before.
  if (under(pathname, "/admin")) return finish(NextResponse.redirect(new URL("/", env.publicBaseUrl())));
  // A server action posted from an app page (its session ended meanwhile) goes on: a redirect here would carry the POST
  // to the landing page, which has no such action. Each action checks access itself and redirects the way Next expects.
  if (request.headers.has("next-action")) return pass();
  // Every other matched path is an app page: to the landing page, coming back here once signed in with the code.
  return finish(NextResponse.redirect(new URL(gateHref(pathname + request.nextUrl.search), env.publicBaseUrl())));
}

export const config = {
  // The app's pages (the (app) route group; keep this list in step with it, though the (app) layout also turns away
  // any page missed here), the Payload admin and the API, except POST /api/capture. Not the landing page, the
  // marketing pages or static assets. Next buffers a proxied
  // request's whole body (up to experimental.proxyClientMaxBodySize, 10 MB) before the route runs, so the capture
  // upload skips the proxy: its route then refuses a caller (guardApi(req): session, pre-release code, read-only
  // while simulating, by the real method), rate-limits, and reads the body with its own 4 MB cap before any of it is
  // buffered (src/lib/ingest/upload.ts). /api/captures/... still goes through here.
  matcher: ["/apps/:path*", "/build/:path*", "/voice/:path*", "/notifications/:path*", "/logs/:path*", "/chats/:path*", "/profile/:path*", "/templates/:path*", "/docs/:path*", "/admin/:path*", "/api/((?!capture/?$).*)", "/cms-api/:path*"],
};
