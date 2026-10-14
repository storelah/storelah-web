/**
 * A text/event-stream parser (the WHATWG "server-sent events" rules) with no browser APIs, so the Expo app can follow
 * GET /api/captures/:id/events over a streamed fetch the way the web follows it with EventSource. Feed it the decoded
 * text as it arrives, in chunks of any size: a frame may be split anywhere, even between the CR and LF of a line end.
 *
 *  - `data:` lines are joined with "\n" (multi-line data); an event is dispatched at the blank line that ends it, and
 *    only when it had a data line;
 *  - `event:` names it, `id:` sets the last event id (kept for the events after it, as EventSource does);
 *  - `retry: <ms>` goes to `onRetry` (digits only, else ignored);
 *  - lines starting with ":" are comments (the server's `: heartbeat`), and unknown fields are ignored;
 *  - lines end with LF, CRLF or a lone CR; one leading space after the colon is dropped; a leading BOM is skipped.
 *
 * `end()` closes the stream: an event not yet ended by a blank line is discarded, as the spec says.
 */

export type SseEvent = { event?: string; data: string; id?: string };
export type SseParser = { feed(chunk: string): void; end(): void };

export function createSseParser(onEvent: (e: SseEvent) => void, onRetry?: (ms: number) => void): SseParser {
  let buf = "";
  let first = true;
  let data: string[] = [];
  let event = "";
  let lastId = "";

  const reset = () => {
    data = [];
    event = "";
  };

  const line = (l: string) => {
    if (l === "") {
      if (data.length)
        onEvent({ data: data.join("\n"), ...(event ? { event } : {}), ...(lastId ? { id: lastId } : {}) });
      reset();
      return;
    }
    if (l.startsWith(":")) return;
    const colon = l.indexOf(":");
    const field = colon === -1 ? l : l.slice(0, colon);
    let value = colon === -1 ? "" : l.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "data") data.push(value);
    else if (field === "event") event = value;
    else if (field === "id") {
      if (!value.includes("\0")) lastId = value;
    } else if (field === "retry" && /^\d+$/.test(value)) onRetry?.(Number(value));
  };

  /** Hands every complete line in `buf` to `line`; a CR at the very end waits for the next chunk (it may be a CRLF). */
  const drain = (final: boolean) => {
    let start = 0;
    for (let i = 0; i < buf.length; i++) {
      const ch = buf[i];
      if (ch !== "\n" && ch !== "\r") continue;
      if (ch === "\r" && i === buf.length - 1 && !final) break;
      line(buf.slice(start, i));
      if (ch === "\r" && buf[i + 1] === "\n") i++;
      start = i + 1;
    }
    buf = buf.slice(start);
  };

  return {
    feed(chunk: string) {
      if (first && chunk) {
        first = false;
        if (chunk.charCodeAt(0) === 0xfeff) chunk = chunk.slice(1);
      }
      buf += chunk;
      drain(false);
    },
    end() {
      drain(true);
      buf = "";
      reset();
    },
  };
}
