/**
 * The OAuth discovery documents at the site root. Better Auth serves them from plugin onRequest hooks that match root
 * paths (/.well-known/...), but only requests to /api/auth/* reach auth.handler, so these root route handlers forward
 * to it (src/app/.well-known/*). Nothing here builds a document: the plugins do, from the same options as the tokens.
 */
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";

/** The issuer's path, "/api/auth": what a client appends to /.well-known/<document> for an issuer with a path. */
async function issuerPath(): Promise<string> {
  return new URL((await auth.$context).baseURL).pathname.replace(/\/$/, "");
}

const notFound = () => NextResponse.json({ error: "not_found" }, { status: 404 });

/** RFC 9728: /.well-known/oauth-protected-resource[/mcp]. mcp() answers both and nothing else. */
export function protectedResourceMetadata(request: Request): Promise<Response> {
  return auth.handler(request);
}

/**
 * The authorization server's RFC 8414 document, answered at the path-inserted form a client derives from the issuer
 * (/.well-known/oauth-authorization-server/api/auth, the first URL MCP clients probe) and at the bare root (where a
 * client on the 2025-03-26 spec looks, beside the MCP server). Any other suffix is not ours.
 */
export async function authorizationServerMetadata(request: Request, suffix: string[] | undefined): Promise<Response> {
  const path = await issuerPath();
  const asked = suffix?.length ? `/${suffix.join("/")}` : "";
  if (asked !== "" && asked !== path) return notFound();
  return auth.handler(rewrite(request, `/.well-known/oauth-authorization-server${path}`));
}

/**
 * /.well-known/openid-configuration/api/auth, the second URL in the MCP spec's fixed probe order. Storelah asks for no
 * openid scope, so Better Auth has no OpenID document of its own; the same RFC 8414 document is served here, so a
 * client that tries this form first still finds the issuer, endpoints, PKCE and registration it needs.
 */
export async function openIdConfiguration(request: Request, suffix: string[] | undefined): Promise<Response> {
  const path = await issuerPath();
  if (`/${(suffix ?? []).join("/")}` !== path) return notFound();
  return auth.handler(rewrite(request, `/.well-known/oauth-authorization-server${path}`));
}

/** The same GET or HEAD at another path of this origin (the hooks only read the method and the pathname). */
function rewrite(request: Request, pathname: string): Request {
  const url = new URL(request.url);
  url.pathname = pathname;
  url.search = "";
  return new Request(url, { method: request.method, headers: request.headers });
}
