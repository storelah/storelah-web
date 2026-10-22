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

type Message = { id?: unknown; method?: string; params?: { name?: unknown } };

/**
 * A tools/call answered in band with ChatGPT's auth challenge. `messages`: the request's one message, or a batch (an
 * older client's array), which gets an array back: each refused call its challenge, every other request with an id a
 * JSON-RPC error saying it was not run (the batch is answered as a whole), notifications nothing. `modern`: the
 * request was on the 2026-07-28 revision, whose results carry `resultType`.
 */
export function inBandAuthError(messages: Message | Message[], refused: (m: Message) => boolean, message: string, challenges: string[], modern: boolean): Response {
  const result = {
    content: [{ type: "text", text: message }],
    _meta: { "mcp/www_authenticate": challenges },
    isError: true,
    ...(modern ? { resultType: "complete" } : {}),
  };
  if (!Array.isArray(messages)) return Response.json({ jsonrpc: "2.0", id: messages.id ?? null, result }, { status: 200 });
  const answers = messages
    .filter((m) => m.id !== undefined)
    .map((m) => (refused(m) ? { jsonrpc: "2.0", id: m.id, result } : { jsonrpc: "2.0", id: m.id, error: { code: -32000, message: `Not run: ${message}` } }));
  return Response.json(answers, { status: 200 });
}

/**
 * The rate limiter's 429 (src/lib/rate-limit.ts: JSON { error, retryAfter }) as a JSON-RPC error body, keeping the
 * status and Retry-After, so an MCP client reads the reason the way it reads every other refusal.
 */
export async function rateLimitedRpc(limited: Response): Promise<Response> {
  const body = (await limited.json().catch(() => ({}))) as { error?: string; retryAfter?: number };
  const headers = new Headers({ "content-type": "application/json" });
  const retry = limited.headers.get("retry-after");
  if (retry) headers.set("retry-after", retry);
  return new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: body.error ?? "Too many requests. Try again shortly.", data: { retryAfter: body.retryAfter ?? null } }, id: null }), { status: limited.status, headers });
}
