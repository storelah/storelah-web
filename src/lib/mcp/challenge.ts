/**
 * The web side of the /mcp auth challenges: the bodies come from @storelah/shared/mcp/challenge (pure), these wrap them
 * in the responses the route returns.
 */
import { inBandAuthBody, rateLimitedBody, type RpcMessage } from "@storelah/shared/mcp/challenge";

export { bearerChallenge, isChatGptClient } from "@storelah/shared/mcp/challenge";

/** A tools/call (or a batch holding one) answered in band, HTTP 200 (inBandAuthBody). */
export function inBandAuthError(messages: RpcMessage | RpcMessage[], refused: (m: RpcMessage) => boolean, message: string, challenges: string[], modern: boolean): Response {
  return Response.json(inBandAuthBody(messages, refused, message, challenges, modern), { status: 200 });
}

/** The rate limiter's 429 as a JSON-RPC error body, keeping the status and Retry-After. */
export async function rateLimitedRpc(limited: Response): Promise<Response> {
  const body = (await limited.json().catch(() => ({}))) as { error?: string; retryAfter?: number };
  const headers = new Headers({ "content-type": "application/json" });
  const retry = limited.headers.get("retry-after");
  if (retry) headers.set("retry-after", retry);
  return new Response(JSON.stringify(rateLimitedBody(body)), { status: limited.status, headers });
}
