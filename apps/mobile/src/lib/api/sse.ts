// Server-sent events over a streamed fetch (GET /api/captures/:id/events): React Native has no EventSource, so this
// reads expo/fetch's body stream and hands the text to the shared parser. It sends the same cookie and x-client as
// apiFetch; a failed response surfaces as an ApiFailure through `onError`. Reconnecting is the caller's call, using
// the `retry:` interval the server sends.
import { fetch } from "expo/fetch";

import { createSseParser, type SseEvent } from "@storelah/shared/capture/sse";

import { API_URL, ApiFailure, authHeaders, failureOf } from "./client";
import { readText } from "./stream";

export type { SseEvent };

export type SseOptions = {
  onEvent: (e: SseEvent) => void;
  /** The server's `retry: <ms>`: how long to wait before reconnecting. */
  onRetry?: (ms: number) => void;
  /** A non-2xx response (its ApiFailure) or a dropped connection (status 0, action "retry"). Not called on close. */
  onError?: (err: ApiFailure) => void;
  /** The server ended the stream. Not called on close. */
  onEnd?: () => void;
  signal?: AbortSignal;
};

export type SseConnection = { close(): void };

/** `path` is a `routes.*()` path. Opens at once; `close()` (or aborting `signal`) stops it and silences callbacks. */
export function openSse(path: string, o: SseOptions): SseConnection {
  const ctrl = new AbortController();
  const close = () => ctrl.abort();
  if (o.signal?.aborted) close();
  else o.signal?.addEventListener("abort", close, { once: true });

  void (async () => {
    try {
      if (ctrl.signal.aborted) return;
      const headers = await authHeaders({ accept: "text/event-stream", "cache-control": "no-cache" });
      if (ctrl.signal.aborted) return;
      const res = await fetch(`${API_URL}${path}`, { headers, credentials: "omit", signal: ctrl.signal });
      if (!res.ok) throw await failureOf(res, headers.has("cookie"));

      const parser = createSseParser(
        (e) => {
          if (!ctrl.signal.aborted) o.onEvent(e);
        },
        (ms) => o.onRetry?.(ms),
      );
      await readText(res, (text) => parser.feed(text), ctrl.signal);
      parser.end();
      if (!ctrl.signal.aborted) o.onEnd?.();
    } catch (err) {
      if (ctrl.signal.aborted) return;
      o.onError?.(err instanceof ApiFailure ? err : new ApiFailure(0, "retry", "The connection was lost."));
    } finally {
      o.signal?.removeEventListener("abort", close);
    }
  })();

  return { close };
}
