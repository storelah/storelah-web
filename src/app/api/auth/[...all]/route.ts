import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";
import { clientIp } from "@storelah/shared/http/client-ip";
import { rateLimit } from "@/lib/rate-limit";

const handlers = toNextJsHandler(auth);

/**
 * Dynamic client registration (POST /api/auth/oauth2/register) needs no account, so anyone can call it: it is limited
 * per IP address here with the app's own counter (Postgres, shared by every replica; RATE_LIMIT_REGISTER_PER_MINUTE).
 * Better Auth's built-in limiter is not used for it: it is off outside production, keeps its counts in each process's
 * memory, and behind Railway's proxy (several x-forwarded-for hops, no trusted proxies configured) would put every
 * client in one shared bucket.
 */
export async function POST(request: Request) {
  if (new URL(request.url).pathname === "/api/auth/oauth2/register") {
    const limited = await rateLimit("register", `ip:${clientIp((n) => request.headers.get(n))}`);
    if (limited) return limited;
  }
  return handlers.POST(request);
}

export const { GET } = handlers;
