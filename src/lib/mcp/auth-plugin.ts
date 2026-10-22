/**
 * The MCP layer's guards on Better Auth's OAuth endpoints, as a Better Auth plugin so each one reads exactly what Better
 * Auth itself reads (its parsed body and query, its client lookup), never a second parse of the raw request:
 *
 *  - Client discovery. Better Auth's getClient() fetches and stores the Client ID Metadata Document of an https
 *    client_id it has not seen, from every endpoint that names a client (authorize, token, revoke, introspect,
 *    public-client-prelogin), before any session check. The guard wraps cimd's discovery `resolve` itself, the one call
 *    all of them go through, and charges a per-IP limit when it is called for a client with no stored row (first
 *    sight). A stored client's revalidation costs nothing.
 *  - Dynamic client registration (POST /oauth2/register, no account needed): a per-IP limit.
 *  - Refresh tokens of an ended connection. A refresh_token grant is refused when the person has no consent for the
 *    client any more, or the token is older than the newest consent: Better Auth revokes and inserts refresh tokens
 *    outside a transaction, so one can survive a racing Disconnect, and after a reconnect it would mint tokens with a
 *    fresh iat. Refused here, Better Auth never sees it, so its reuse detection does not revoke the new connection.
 *
 * The per-IP limits use the app's own counter (src/lib/rate-limit.ts: Postgres, shared by every replica) with the
 * address hashed (src/lib/ip-hash.ts). Better Auth's built-in limiter (on in production, per process) is configured in
 * src/lib/auth.ts: it is switched off for /oauth2/register (counted here instead), /oauth2/token and /oauth2/revoke.
 */
import { createHash } from "node:crypto";
import { createCimdClientDiscovery, type CimdOptions } from "@better-auth/cimd";
import { extendOAuthProvider } from "@better-auth/oauth-provider";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { and, eq } from "drizzle-orm";
import { clientIp } from "@storelah/shared/http/client-ip";
import { db } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { ipSubject } from "@/lib/ip-hash";
import { rateLimit } from "@/lib/rate-limit";
import type { HitStore, RateAction } from "@/lib/rate-limit-core";

/**
 * Counts one hit of the caller's IP for `action`. Over the limit: Better Auth's 429 with the app's message and
 * Retry-After. The counter could not be read (the limiter answers 503 rather than let a request through unmetered):
 * that 503, as it is. `store` is for tests.
 */
export async function limitIp(action: RateAction, request: Request | undefined, store?: HitStore): Promise<void> {
  // A server-side call (auth.api.* from the app's own code) has no request and no caller to limit.
  if (!request) return;
  const limited = await rateLimit(action, ipSubject(clientIp((n) => request.headers.get(n))), store);
  if (!limited) return;
  const body = (await limited.json().catch(() => ({}))) as { error?: string; retryAfter?: number };
  const retryAfter = limited.headers.get("retry-after") ?? (limited.status === 429 ? "60" : "5");
  if (limited.status !== 429)
    throw new APIError("SERVICE_UNAVAILABLE", { error: "temporarily_unavailable", error_description: body.error, message: body.error }, { "retry-after": retryAfter });
  throw new APIError("TOO_MANY_REQUESTS", { error: "rate_limited", error_description: body.error, message: body.error, retryAfter: body.retryAfter }, { "retry-after": retryAfter });
}

/** How Better Auth stores a token (storeTokens "hashed", the default): base64url SHA-256, no padding. */
const stored = (token: string) => createHash("sha256").update(token).digest("base64url");

const invalidGrant = (description: string) => new APIError("BAD_REQUEST", { error: "invalid_grant", error_description: description });

/** A refresh token from a connection the person ended: throws invalid_grant. Anything else passes to Better Auth. */
async function refuseStaleRefresh(body: Record<string, unknown> | undefined): Promise<void> {
  const token = body?.refresh_token;
  if (body?.grant_type !== "refresh_token" || typeof token !== "string" || !token) return;
  const [row] = await db
    .select({ clientId: t.authOauthRefreshTokens.clientId, userId: t.authOauthRefreshTokens.userId, createdAt: t.authOauthRefreshTokens.createdAt })
    .from(t.authOauthRefreshTokens)
    .where(eq(t.authOauthRefreshTokens.token, stored(token)))
    .limit(1);
  if (!row) return;
  const consents = await db
    .select({ createdAt: t.authOauthConsents.createdAt })
    .from(t.authOauthConsents)
    .where(and(eq(t.authOauthConsents.clientId, row.clientId), eq(t.authOauthConsents.userId, row.userId)));
  if (consents.length === 0) throw invalidGrant("This app was disconnected. Connect it again.");
  const newest = Math.max(...consents.map((c) => c.createdAt?.getTime() ?? 0));
  if (row.createdAt && row.createdAt.getTime() < newest) throw invalidGrant("This sign-in is from before the app was connected again.");
}

/**
 * cimd() with its discovery wrapped: the same metadata profile, transport and caches (createCimdClientDiscovery is what
 * cimd() itself builds), registered the way cimd() registers it, plus the first-sight limit in front of `resolve`.
 */
export function guardedCimd(options: CimdOptions): BetterAuthPlugin {
  const discovery = createCimdClientDiscovery(options);
  const resolve = discovery.resolve;
  const guarded = {
    ...discovery,
    resolve: (async (ctx, clientId, existing) => {
      if (!existing) await limitIp("discover", (ctx as { request?: Request }).request);
      return resolve(ctx, clientId, existing);
    }) as typeof resolve,
  };
  return {
    id: "cimd",
    init(ctx) {
      extendOAuthProvider(ctx, { clientDiscovery: guarded });
    },
  };
}

/** The registration limit and the stale-refresh refusal, on the endpoints' own parsed input. */
export function mcpAuthGuards(): BetterAuthPlugin {
  return {
    id: "storelah-mcp-guards",
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === "/oauth2/register",
          handler: createAuthMiddleware(async (ctx) => {
            await limitIp("register", ctx.request);
          }),
        },
        {
          matcher: (ctx) => ctx.path === "/oauth2/token",
          handler: createAuthMiddleware(async (ctx) => {
            await refuseStaleRefresh(ctx.body as Record<string, unknown> | undefined);
          }),
        },
      ],
    },
  };
}
