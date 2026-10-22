import { toNextJsHandler } from "better-auth/next-js";
import { clientIp } from "@storelah/shared/http/client-ip";
import { auth } from "@/lib/auth";
import { discoveryLimit, staleRefreshRefusal } from "@/lib/mcp/auth-guards";
import { rateLimit } from "@/lib/rate-limit";

const handlers = toNextJsHandler(auth);
const path = (request: Request) => new URL(request.url).pathname;

/**
 * Better Auth, with three checks in front of its OAuth endpoints (src/lib/mcp/auth-guards.ts):
 *  - dynamic client registration needs no account, so it is limited per IP address with the app's own counter
 *    (Postgres, shared by every replica; RATE_LIMIT_REGISTER_PER_MINUTE). Better Auth's built-in limiter is not used:
 *    it is off outside production, counts in each process's memory, and needs trusted-proxy settings to see Railway's
 *    client address;
 *  - an authorize request for a metadata-document client not stored yet is limited per IP the same way
 *    (RATE_LIMIT_CLIENT_DISCOVERY_PER_MINUTE);
 *  - a refresh token from a connection the person ended is refused before Better Auth sees it.
 */
export async function POST(request: Request) {
  const p = path(request);
  if (p === "/api/auth/oauth2/register") {
    const limited = await rateLimit("register", `ip:${clientIp((n) => request.headers.get(n))}`);
    if (limited) return limited;
  }
  if (p === "/api/auth/oauth2/authorize") {
    const limited = await discoveryLimit(request);
    if (limited) return limited;
  }
  if (p === "/api/auth/oauth2/token") {
    const stale = await staleRefreshRefusal(request);
    if (stale) return stale;
  }
  return handlers.POST(request);
}

export async function GET(request: Request) {
  if (path(request) === "/api/auth/oauth2/authorize") {
    const limited = await discoveryLimit(request);
    if (limited) return limited;
  }
  return handlers.GET(request);
}
