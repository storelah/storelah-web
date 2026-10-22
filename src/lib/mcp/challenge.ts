/**
 * How /mcp tells a client its authorization is not enough. Two conventions, picked per client:
 *  - the spec's, at the transport: HTTP 401 (sign in) or 403 `insufficient_scope` (ask for more) with a
 *    WWW-Authenticate challenge. Claude starts sign-in only from these; a tool error with the same text is just text
 *    to it (docs/research/mcp-sdk-and-auth-spec.md).
 *  - ChatGPT's, in band, for a tool call: HTTP 200 with a tool result that has `isError: true` and
 *    `_meta["mcp/www_authenticate"]`, an array of RFC 7235 challenge strings carrying `error` and `error_description`
 *    (docs/research/mcp-chatgpt-connectors.md, section 4). That is what shows ChatGPT's linking UI for the tool.
 * A missing or invalid token is a transport 401 for everyone: ChatGPT restarts OAuth from it too.
 */

/**
 * ChatGPT and Codex, by their Client ID Metadata Document URLs: the stable https://chatgpt.com/oauth/client.json, the
 * per-callback https://chatgpt.com/oauth/<callback id>/client.json, and Codex's under /oauth/codex/.
 */
export function isChatGptClient(clientId: string): boolean {
  return /^https:\/\/chatgpt\.com\/oauth\/(?:[A-Za-z0-9_-]+\/)*client\.json$/.test(clientId);
}

/** One RFC 7235 Bearer challenge: the metadata document, the error and what it means. */
export function bearerChallenge(resourceMetadata: string, error: string, description: string, scope?: string): string {
  const q = (s: string) => s.replace(/["\\]/g, "");
  return `Bearer resource_metadata="${q(resourceMetadata)}", error="${q(error)}", error_description="${q(description)}"${scope ? `, scope="${q(scope)}"` : ""}`;
}

/**
 * A tools/call answered in band with ChatGPT's auth challenge. `modern`: the request was on the 2026-07-28 revision,
 * whose results carry `resultType`.
 */
export function inBandAuthError(rpcId: unknown, message: string, challenges: string[], modern: boolean): Response {
  const result = {
    content: [{ type: "text", text: message }],
    _meta: { "mcp/www_authenticate": challenges },
    isError: true,
    ...(modern ? { resultType: "complete" } : {}),
  };
  return Response.json({ jsonrpc: "2.0", id: rpcId ?? null, result }, { status: 200 });
}
