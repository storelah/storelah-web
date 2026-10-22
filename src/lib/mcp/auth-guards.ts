/**
 * Checks the auth route (src/app/api/auth/[...all]/route.ts) runs before Better Auth sees an OAuth request, for what
 * Better Auth does not check itself:
 *  - a refresh token from a connection the person ended. Better Auth revokes and inserts refresh tokens outside a
 *    transaction (a refresh racing Disconnect can leave one live), and once the client connects again, such a token
 *    would mint access tokens with a fresh iat that pass /mcp's consent check. So a refresh_token grant is refused when
 *    the client has no consent from that person any more, or the token is older than the newest consent. Refused here,
 *    Better Auth never sees the stale token, so its reuse detection does not revoke the new connection's tokens.
 *  - a Client ID Metadata Document fetched for nobody: GET /oauth2/authorize with an https client_id makes the server
 *    fetch and store that document before any session check. Each such first sight of a URL counts against a per-IP
 *    limit; a client already stored costs nothing.
 */
import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { clientIp } from "@storelah/shared/http/client-ip";
import { db } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { rateLimit } from "@/lib/rate-limit";

/** The request's OAuth parameters: the query, and a form or JSON body (read from a clone, so Better Auth still gets it). */
async function params(request: Request): Promise<URLSearchParams> {
  const out = new URL(request.url).searchParams;
  if (request.method !== "POST") return out;
  const type = request.headers.get("content-type") ?? "";
  try {
    if (type.includes("application/x-www-form-urlencoded")) for (const [k, v] of new URLSearchParams(await request.clone().text())) out.append(k, v);
    else if (type.includes("application/json")) {
      const body = (await request.clone().json()) as Record<string, unknown>;
      for (const [k, v] of Object.entries(body ?? {})) if (typeof v === "string") out.append(k, v);
    }
  } catch {
    // An unreadable body is Better Auth's to refuse.
  }
  return out;
}

/** How Better Auth stores a token (storeTokens "hashed", the default): base64url SHA-256, no padding. */
const stored = (token: string) => createHash("sha256").update(token).digest("base64url");

const refused = (description: string) => Response.json({ error: "invalid_grant", error_description: description }, { status: 400, headers: { "cache-control": "no-store" } });

/** A refresh_token grant whose token belongs to an ended connection, refused; null for anything else. */
export async function staleRefreshRefusal(request: Request): Promise<Response | null> {
  const p = await params(request);
  const token = p.get("refresh_token");
  if (p.get("grant_type") !== "refresh_token" || !token) return null;
  const [row] = await db
    .select({ clientId: t.authOauthRefreshTokens.clientId, userId: t.authOauthRefreshTokens.userId, createdAt: t.authOauthRefreshTokens.createdAt })
    .from(t.authOauthRefreshTokens)
    .where(eq(t.authOauthRefreshTokens.token, stored(token)))
    .limit(1);
  if (!row) return null;
  const consents = await db
    .select({ createdAt: t.authOauthConsents.createdAt })
    .from(t.authOauthConsents)
    .where(and(eq(t.authOauthConsents.clientId, row.clientId), eq(t.authOauthConsents.userId, row.userId)));
  if (consents.length === 0) return refused("This app was disconnected. Connect it again.");
  const newest = Math.max(...consents.map((c) => c.createdAt?.getTime() ?? 0));
  if (row.createdAt && row.createdAt.getTime() < newest) return refused("This sign-in is from before the app was connected again.");
  return null;
}

/** An authorize request naming a metadata-document client not stored yet: counted per IP; the 429 when over. */
export async function discoveryLimit(request: Request): Promise<Response | null> {
  const clientId = (await params(request)).get("client_id");
  if (!clientId || !/^https:\/\//i.test(clientId)) return null;
  const [known] = await db.select({ id: t.authOauthClients.id }).from(t.authOauthClients).where(eq(t.authOauthClients.clientId, clientId)).limit(1);
  if (known) return null;
  return rateLimit("discover", `ip:${clientIp((n) => request.headers.get(n))}`);
}
