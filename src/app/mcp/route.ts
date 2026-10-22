/**
 * POST /mcp: the MCP endpoint (docs/architecture/mcp.md). Outside the proxy's matcher: no cookie, a bearer token.
 *
 *   1. Origin and Host: the MCP spec requires refusing a browser origin that is not allowed (DNS rebinding), and the
 *      SDK's handler checks neither.
 *   2. The token (requireMcpAuth): signature against our JWKS, issuer, audience = this endpoint, expiry, azp, data:read.
 *      Without one: 401 with WWW-Authenticate: Bearer resource_metadata=…, which starts the client's sign-in.
 *   3. The consent still stands: a JWT lives for an hour, but a person who disconnects the client (deletes the
 *      consent) cuts it off at the next call, not at expiry.
 *   4. The person's workspace (tenantForUser): only an admitted user has one.
 *   5. A write tool called without data:write: 403 insufficient_scope, so a client can ask for it; to ChatGPT an
 *      in-band tool error carrying _meta["mcp/www_authenticate"] instead (src/lib/mcp/challenge.ts).
 *   6. The per-minute limit on tool calls.
 *   7. The SDK handler, stateless, both protocol eras, with the caller in authInfo.
 */
import { createInsufficientScopeError } from "better-auth/oauth2";
import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler, hostHeaderValidationResponse, originValidationResponse, type AuthInfo } from "@modelcontextprotocol/server";
import { and, eq } from "drizzle-orm";
import { PRERELEASE_MESSAGE } from "@storelah/shared/api/errors";
import { auth, MCP_RESOURCE } from "@/lib/auth";
import { db } from "@/lib/db/client";
import { authOauthConsents } from "@/lib/db/schema";
import { tenantForUser } from "@/lib/db/tenant";
import { env } from "@/lib/env";
import { bearerChallenge, inBandAuthError, isChatGptClient } from "@/lib/mcp/challenge";
import { SCOPE_READ, SCOPE_WRITE } from "@/lib/mcp/scopes";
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
  return rpcError(401, message, { "WWW-Authenticate": bearerChallenge(resourceMetadata(), "invalid_token", message) });
}

/** The JSON-RPC messages of the body (one, or a batch from an older client); [] when it is not JSON. */
type RpcMessage = { id?: unknown; method?: string; params?: { name?: unknown; _meta?: Record<string, unknown> } };
function messages(body: unknown): RpcMessage[] {
  const list = Array.isArray(body) ? body : [body];
  return list.filter((m): m is RpcMessage => !!m && typeof m === "object");
}

async function serve(request: Request): Promise<Response> {
  const refused = originValidationResponse(request, [ownHost(), ...env.mcpAllowedOrigins()]) ?? hostHeaderValidationResponse(request, allowedHosts());
  if (refused) return refused;

  // Read once here, handed to the SDK as parsedBody: the route needs to see which tool is called before it runs.
  const raw = request.method === "POST" ? await request.text() : "";
  let parsedBody: unknown;
  try {
    parsedBody = raw ? JSON.parse(raw) : undefined;
  } catch {
    parsedBody = undefined;
  }

  return requireMcpAuth(
    auth,
    async (req, claims) => {
      const userId = String(claims.sub ?? "");
      const clientId = String(claims.azp ?? "");
      const scopes = String(claims.scope ?? "").split(" ").filter(Boolean);
      const [consent] = await db
        .select({ id: authOauthConsents.id })
        .from(authOauthConsents)
        .where(and(eq(authOauthConsents.clientId, clientId), eq(authOauthConsents.userId, userId)))
        .limit(1);
      if (!consent) return signInAgain("This app is no longer connected to Storelah. Connect it again.");
      const tenant = await tenantForUser(userId);
      if ("refused" in tenant) return tenant.refused === "no_user" ? signInAgain("This Storelah account no longer exists.") : rpcError(403, PRERELEASE_MESSAGE);

      const calls = messages(parsedBody).filter((m) => m.method === "tools/call");
      const denied = calls.find((m) => WRITE_TOOL_NAMES.has(String(m.params?.name)));
      if (denied && !scopes.includes(SCOPE_WRITE)) {
        const why = "Changing entries needs the data:write permission.";
        // ChatGPT shows its linking UI from an in-band challenge; every other client steps up from the 403.
        if (isChatGptClient(clientId)) {
          const modern = req.headers.get("mcp-protocol-version") === "2026-07-28" || !!denied.params?._meta?.["io.modelcontextprotocol/protocolVersion"];
          return inBandAuthError(denied.id, why, [bearerChallenge(resourceMetadata(), "insufficient_scope", why, `${SCOPE_READ} ${SCOPE_WRITE}`)], modern);
        }
        throw createInsufficientScopeError([SCOPE_READ, SCOPE_WRITE], why);
      }
      if (calls.length) {
        const limited = await rateLimit("mcp", userId);
        if (limited) return limited;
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
    { resource: MCP_RESOURCE, requiredScopes: [SCOPE_READ] },
  )(request);
}

export const POST = serve;
export const GET = serve;
export const DELETE = serve;
