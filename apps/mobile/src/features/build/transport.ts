// The build chat's transport (web BuildPrompt.tsx's DefaultChatTransport): POST /api/build streamed over expo/fetch,
// the AI SDK UI message stream read by the SDK itself. It carries the session cookie and x-client as apiFetch does
// (credentials "omit"), and sends only the newest message: the server keeps the history (src/lib/ai/build-history.ts).
// A refused request (400, 409 while the last reply runs, 429 past the limits) is turned into an ApiFailure before the
// SDK sees it, so the chat's error keeps its status, its message and the 429's wait.
import { DefaultChatTransport, type UIMessage } from "ai";
import { fetch as expoFetch } from "expo/fetch";

import { CHAT_BUSY } from "@storelah/shared/ai/prompt-limits";
import type { RequestOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";
import type { SharedBuildChatMessage } from "@storelah/shared/build/tools";

import { API_URL, ApiFailure, authHeaders, failureOf } from "@/lib/api/client";

/** One message of the conversation, as the server streams and saves it. */
export type BuildChatMessage = SharedBuildChatMessage;

/** What every request of the conversation carries besides its id and newest message, read when it is sent. */
export type BuildSendContext = {
  /** The model picked beside the prompt; none sends the server's default. */
  model?: string;
  /** The template the conversation starts from: required for a new one, the saved one wins after that. */
  template?: string;
};

/** The request body: the conversation's id, its newest message only, and the picked model and template. */
export function buildRequestBody<M extends UIMessage>(
  id: string,
  messages: readonly M[],
  ctx: BuildSendContext,
): RequestOf<"build"> {
  return {
    id,
    message: messages.at(-1) as RequestOf<"build">["message"],
    ...(ctx.model ? { model: ctx.model } : {}),
    ...(ctx.template ? { template: ctx.template } : {}),
  };
}

/** A dropped or refused connection, before the answer or part way through it: status 0, as the SSE client names it. */
const OFFLINE = "Check your connection, then try again.";

/**
 * POST /api/build's 409 for a conversation that moved on without this screen, in the app's words: the server's tell the
 * web to reload its page (build-history.ts), and the app has no page, only the Reload button beside this line.
 */
export const CHAT_CHANGED = "This conversation changed elsewhere. Reload to see the latest.";

/**
 * A reply whose connection dropped while its body streamed. expo/fetch errors the body with a plain Error in the
 * platform's words ("The network connection was lost.", OkHttp's "unexpected end of stream"), and the SDK passes it
 * on as it is, just as it passes on an error the reply streamed in the server's own words; so buildFetch reads the
 * body through readDropped, which turns the first into this.
 */
export class StreamDropped extends Error {
  constructor() {
    super(OFFLINE);
    this.name = "StreamDropped";
  }
}

/** `body` read as it is, a failed read turned into StreamDropped; a stop rethrows its abort, so it stays a stop. */
function readDropped(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal | null | undefined,
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) controller.close();
        else controller.enqueue(value);
      } catch (e) {
        controller.error(signal?.aborted ? e : new StreamDropped());
      }
    },
    cancel: (reason) => reader.cancel(reason),
  });
}

/**
 * The fetch the transport sends with: expo/fetch (its body streams on iOS and Android), the auth headers added, a
 * failed response thrown as its ApiFailure, and a connection that drops part way through the body as StreamDropped. A
 * stopped request rethrows the abort as it is, so the SDK reads it as stopped, not failed.
 */
export async function buildFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = await authHeaders(init.headers);
  headers.set("accept", "text/event-stream");
  let res: Awaited<ReturnType<typeof expoFetch>>;
  try {
    res = await expoFetch(String(input), {
      method: init.method ?? "POST",
      body: typeof init.body === "string" ? init.body : undefined,
      headers,
      credentials: "omit",
      signal: init.signal ?? undefined,
    });
  } catch (e) {
    if (init.signal?.aborted) throw e;
    throw new ApiFailure(0, "retry", OFFLINE);
  }
  if (!res.ok) throw await failureOf(res, headers.has("cookie"));
  // What the SDK reads of the answer (HttpChatTransport): ok, status, headers and the body stream. expo/fetch's
  // response is not the DOM Response class, and its body is a getter, so the read-through body goes on a copy.
  const body = res.body && readDropped(res.body, init.signal);
  return { ok: res.ok, status: res.status, headers: res.headers, body } as unknown as Response;
}

/**
 * The chat's transport and the context its requests carry. The context is set as the screen's picks change and read at
 * each send, also for the request sent by itself after an answered question.
 */
export function createBuildTransport(initial: BuildSendContext = {}) {
  let context = initial;
  const transport = new DefaultChatTransport<BuildChatMessage>({
    api: `${API_URL}${routes.build()}`,
    credentials: "omit",
    fetch: buildFetch,
    prepareSendMessagesRequest: ({ id, messages }) => ({ body: buildRequestBody(id, messages, context) }),
  });
  return {
    transport,
    setContext(next: BuildSendContext) {
      context = next;
    },
  };
}

/** The longest 429 wait the send button sits out; a longer one (a weekly quota) is only said. */
export const HOLD_LIMIT_S = 5 * 60;

/** Why the last request failed, in words, and what the screen does about it. */
export type ChatFailure = {
  message: string;
  status: number;
  /**
   * The same request sent again can go through: a dropped connection, 409 while the last reply still runs, 503, a 429
   * once its short wait is over.
   */
  retryable: boolean;
  /**
   * No reply reached the screen (the request was refused, or no answer came at all), so the conversation on screen is
   * still the one that was sent.
   */
  refused: boolean;
  /**
   * 409: the server's copy of the conversation moved on without this screen (another device, a reply this screen never
   * saw), so sending again only meets the same answer; reading it again is what helps.
   */
  stale: boolean;
  /** 429: seconds before another send is let through, when short enough to wait for. */
  holdFor?: number;
};

/**
 * The chat's error as the screen shows it (web BuildPrompt's chatError): a refused request's own message (400, 409,
 * 429 with its wait), an error streamed by the reply (already in words, written for the person by the server), or the
 * connection line.
 */
export function chatFailure(error: Error | undefined | null): ChatFailure | null {
  if (!error) return null;
  if (error instanceof ApiFailure) {
    const hold =
      error.status === 429 && error.retryAfter != null && error.retryAfter > 0 && error.retryAfter <= HOLD_LIMIT_S
        ? Math.ceil(error.retryAfter)
        : undefined;
    // POST /api/build has two 409s: one reply at a time (CHAT_BUSY, gone once that reply ends) and a conversation that
    // changed since this screen read it (build-history.ts), which the same request only meets again.
    const busy = error.status === 409 && error.message === CHAT_BUSY;
    const stale = error.status === 409 && !busy;
    return {
      message: stale ? CHAT_CHANGED : error.message || OFFLINE,
      status: error.status,
      retryable: error.status === 0 || busy || error.status === 503 || (error.status === 429 && hold != null),
      refused: true,
      stale,
      ...(hold ? { holdFor: hold } : {}),
    };
  }
  // A dropped stream is StreamDropped (buildFetch), or a TypeError from a fetch that throws one (the browser's); the
  // server's own words come as a plain Error.
  if (error instanceof StreamDropped || error.name === "TypeError" || !error.message) {
    return { message: OFFLINE, status: 0, retryable: true, refused: false, stale: false };
  }
  return { message: error.message, status: 200, retryable: false, refused: false, stale: false };
}
