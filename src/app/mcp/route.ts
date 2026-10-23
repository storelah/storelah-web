/**
 * POST /mcp: the MCP endpoint (docs/architecture/mcp.md). Outside the proxy's matcher: no cookie, a bearer token.
 *
 *   1. Origin and Host: the MCP spec requires refusing a browser origin that is not allowed (DNS rebinding), and the
 *      SDK's handler checks neither. Nothing reads the body before the token is verified.
 *   2. The token (requireMcpAuth): signature against our JWKS, issuer, audience = this endpoint, expiry, azp, data:read.
 *      Without one: 401 with WWW-Authenticate: Bearer resource_metadata=…, scope="data:read data:write", which starts
 *      the client's sign-in asking for both scopes.
 *   2b. The per-minute limit, on every authenticated request (a JSON-RPC 429), then the body, capped at 1 MB (413).
 *   3. The consent still stands and covers the token's scopes: a JWT lives for an hour, but a person who disconnects
 *      the client or narrows what it may do cuts it off at the next call, not at expiry.
 *   4. The person's workspace (tenantForUser): only an admitted user has one.
 *   5. A write tool called without data:write: 403 insufficient_scope, so a client can ask for it; to ChatGPT an
 *      in-band tool error carrying _meta["mcp/www_authenticate"] instead (@storelah/shared/mcp/challenge, wrapped in src/lib/mcp/challenge.ts).
 *   6. The SDK handler, stateless, both protocol eras, with the caller in authInfo.
 */
import { createInsufficientScopeError } from "better-auth/oauth2";
import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler, hostHeaderValidationResponse, originValidationResponse, type AuthInfo } from "@modelcontextprotocol/server";
import { and, desc, eq } from "drizzle-orm";
import { PRERELEASE_MESSAGE } from "@storelah/shared/api/errors";
import { auth, MCP_RESOURCE } from "@/lib/auth";
import { db } from "@/lib/db/client";
import { authOauthClients, authOauthConsents } from "@/lib/db/schema";
import { tenantForUser } from "@/lib/db/tenant";
import { env } from "@/lib/env";
import { bearerChallenge, inBandAuthError, isChatGptClient, rateLimitedRpc } from "@/lib/mcp/challenge";
import { readCapped } from "@/lib/ingest/upload";
import { SCOPE_READ, SCOPE_WRITE } from "@storelah/shared/mcp/scopes";
import { createMcpServer, WRITE_TOOL_NAMES } from "@/lib/mcp/server";
import type { McpCaller } from "@/lib/mcp/tools";
import { rateLimit } from "@/lib/rate-limit";

const handler = createMcpHandler((ctx) => createMcpServer(callerOf(ctx.authInfo)));

/** The caller the route verified, carried to the server factory in authInfo.extra. */
function callerOf(info: AuthInfo | undefined): McpCaller {
  const extra = info?.extra as { userId?: string; tenantId?: string } | undefined;
  if (!info || !extra?.userId || !extra.tenantId) throw new Error("MCP request reached the server without a verified caller");
  return { userId: extra.userId, tenantId: extra.tenantId, clientId: info.clientId, scopes: info.scopes };
}

const ownHost = () => new URL(env.publicBaseUrl()).hostname;
const allowedHosts = () => [ownHost(), ...(process.env.RAILWAY_PUBLIC_DOMAIN ? [process.env.RAILWAY_PUBLIC_DOMAIN] : [])];

/** A JSON-RPC error body with an HTTP status, the shape the SDK and requireMcpAuth answer with. */
function rpcError(status: number, message: string, headers?: Record<string, string>) {
  return Response.json({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }, { status, headers });
}

/** The protected-resource metadata document every challenge points at. */
const resourceMetadata = () => `${new URL(env.publicBaseUrl()).origin}/.well-known/oauth-protected-resource/mcp`;

/** 401 that starts the client's sign-in again: the token is fine but what it stood for (the consent, the user) is gone. */
function signInAgain(message: string) {
  return rpcError(401, message, { "WWW-Authenticate": bearerChallenge(resourceMetadata(), "invalid_token", message, CHALLENGE_SCOPES.join(" ")) });
}

/** The JSON-RPC messages of the body (one, or a batch from an older client); [] when it is not JSON. */
type RpcMessage = { id?: unknown; method?: string; params?: { name?: unknown; _meta?: Record<string, unknown> } };
function messages(body: unknown): RpcMessage[] {
  const list = Array.isArray(body) ? body : [body];
  return list.filter((m): m is RpcMessage => !!m && typeof m === "object");
}

/** The most a /mcp request body may be. A tool call is a few hundred bytes; the largest input (log_entry) is 2,000 characters. */
const MAX_MCP_BODY_BYTES = 1_000_000;

/** Every scope a /mcp client should ask for: the 401's challenge names both, so a spec client asks for write too. */
const CHALLENGE_SCOPES = [SCOPE_READ, SCOPE_WRITE];

async function serve(request: Request): Promise<Response> {
  const refused = originValidationResponse(request, [ownHost(), ...env.mcpAllowedOrigins()]) ?? hostHeaderValidationResponse(request, allowedHosts());
  if (refused) return refused;

  return requireMcpAuth(
    auth,
    async (req, claims) => {
      const userId = String(claims.sub ?? "");
      const clientId = String(claims.azp ?? "");
      const scopes = String(claims.scope ?? "").split(" ").filter(Boolean);

      // Counted before anything else costs a query: every authenticated request (initialize, tools/list, ping, a call).
      const limited = await rateLimit("mcp", userId);
      if (limited) return rateLimitedRpc(limited);

      // The body only now, after the token, and capped: an anonymous request never gets it read.
      let parsedBody: unknown;
      if (req.method === "POST") {
        const raw = await readCapped(req, MAX_MCP_BODY_BYTES);
        if (!raw) return rpcError(413, "Request too large.");
        // The body is consumed here, so the SDK gets it parsed; a body that is not JSON is answered here too, with
        // JSON-RPC's parse error, as the SDK would (it cannot read the stream again).
        try {
          parsedBody = JSON.parse(new TextDecoder().decode(raw));
        } catch {
          return Response.json({ jsonrpc: "2.0", error: { code: -32700, message: "Parse error: the request body is not JSON." }, id: null }, { status: 400 });
        }
      }

      // The consent must still stand and cover every scope the token carries: one narrowed or deleted since the token
      // was issued (it lives an hour) cuts the token off now.
      // Every consent row of this client and person: Better Auth finds then creates without a transaction, so a double
      // submit can leave two. The token must satisfy all of them (the narrowest scopes, the newest creation), and a
      // switched-off client none.
      const consents = await db
        .select({ scopes: authOauthConsents.scopes, createdAt: authOauthConsents.createdAt, disabled: authOauthClients.disabled })
        .from(authOauthConsents)
        .innerJoin(authOauthClients, eq(authOauthClients.clientId, authOauthConsents.clientId))
        .where(and(eq(authOauthConsents.clientId, clientId), eq(authOauthConsents.userId, userId)))
        .orderBy(desc(authOauthConsents.createdAt));
      if (consents.length === 0) return signInAgain("This app is no longer connected to Storelah. Connect it again.");
      // A client switched off (auth_oauth_clients.disabled) gets no new tokens from Better Auth; its live JWTs stop here.
      if (consents[0].disabled) return signInAgain("This app has been switched off for Storelah.");
      if (!consents.every((c) => scopes.every((sc) => c.scopes.includes(sc)))) return signInAgain("What this app may do has changed. Connect it again.");
      // A token from before this consent belongs to an earlier connection the person ended (Disconnect deletes the
      // consent; connecting again makes a new one). iat is in whole seconds, so it is compared with the consent's
      // second: a token minted within the same second as a new consent cannot be told apart, and a reconnection needs
      // the person to pass the consent page again, so none is.
      const issuedAt = typeof claims.iat === "number" ? claims.iat : 0;
      const newest = consents[0].createdAt;
      if (newest && issuedAt < Math.floor(newest.getTime() / 1000)) return signInAgain("This app was disconnected since. Connect it again.");
      const tenant = await tenantForUser(userId);
      if ("refused" in tenant) return tenant.refused === "no_user" ? signInAgain("This Storelah account no longer exists.") : rpcError(403, PRERELEASE_MESSAGE);

      const calls = messages(parsedBody).filter((m) => m.method === "tools/call");
      const denied = calls.find((m) => WRITE_TOOL_NAMES.has(String(m.params?.name)));
      if (denied && !scopes.includes(SCOPE_WRITE)) {
        const why = "Changing entries needs the data:write permission.";
        // ChatGPT shows its linking UI from an in-band challenge; every other client steps up from the 403.
        if (isChatGptClient(clientId)) {
          const modern = req.headers.get("mcp-protocol-version") === "2026-07-28" || !!denied.params?._meta?.["io.modelcontextprotocol/protocolVersion"];
          const challenge = bearerChallenge(resourceMetadata(), "insufficient_scope", why, CHALLENGE_SCOPES.join(" "));
          return inBandAuthError(Array.isArray(parsedBody) ? messages(parsedBody) : denied, (m) => WRITE_TOOL_NAMES.has(String(m.params?.name)) && m.method === "tools/call", why, [challenge], modern);
        }
        throw createInsufficientScopeError(CHALLENGE_SCOPES, why);
      }

      const authInfo: AuthInfo = {
        token: (req.headers.get("authorization") ?? "").replace(/^\S+\s+/, ""),
        clientId,
        scopes,
        expiresAt: typeof claims.exp === "number" ? claims.exp : undefined,
        resource: new URL(MCP_RESOURCE),
        extra: { userId, tenantId: tenant.tenantId },
      };
      return handler.fetch(req, { authInfo, parsedBody });
    },
    { resource: MCP_RESOURCE, requiredScopes: [SCOPE_READ], challengeScopes: CHALLENGE_SCOPES },
  )(request);
}

export const POST = serve;
export const GET = serve;
export const DELETE = serve;
