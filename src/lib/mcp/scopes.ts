/**
 * The MCP layer's scopes and resource, with no auth or database imports so the check script and the tests read the
 * same values as the server (src/lib/auth.ts, src/app/mcp/route.ts).
 */

/** Read the person's apps, tables and entries. Every token for /mcp carries it. */
export const SCOPE_READ = "data:read";
/** Add, change and delete entries. The write tools are hidden and refused without it. */
export const SCOPE_WRITE = "data:write";
/**
 * What the authorization server accepts. `scopes` replaces Better Auth's defaults, so offline_access is spelled out or
 * no refresh token is ever issued; mcp() leaves it out of the protected-resource metadata, as the MCP spec asks.
 */
export const OAUTH_SCOPES = [SCOPE_READ, SCOPE_WRITE, "offline_access"];

/** The MCP endpoint's canonical URL (the token audience, the protected resource): the app's public origin + /mcp. */
export function mcpResourceUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/mcp`;
}

/** Where the plugin sends a person to sign in, and to allow a client, during an authorization. */
export const CONNECT_LOGIN_PAGE = "/connect";
export const CONNECT_CONSENT_PAGE = "/connect/consent";
