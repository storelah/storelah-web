import { fetch as expoFetch } from "expo/fetch";

import { ApiFailure } from "@/lib/api/client";
import { openSse, type SseEvent } from "@/lib/api/sse";
import { readLines } from "@/lib/api/stream";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("expo/fetch", () => ({ fetch: jest.fn() }));

// jest-expo may lack TextDecoder and ReadableStream: Node's decoder and a hand-rolled reader stand in.
// eslint-disable-next-line @typescript-eslint/no-require-imports
globalThis.TextDecoder ??= require("util").TextDecoder;
// eslint-disable-next-line @typescript-eslint/no-require-imports
globalThis.TextEncoder ??= require("util").TextEncoder;

const fetchMock = expoFetch as unknown as jest.Mock;
const bytes = (s: string) => new TextEncoder().encode(s);

/** A body whose reads hand out `chunks` one by one; `hold` keeps the last read pending until cancel. */
function body(chunks: Uint8Array[], hold = false) {
  const cancel = jest.fn(async () => {
    release?.({ done: true });
  });
  let release: ((r: { done: boolean; value?: Uint8Array }) => void) | undefined;
  const reader = {
    read: jest.fn(async () => {
      const next = chunks.shift();
      if (next) return { done: false, value: next };
      if (!hold) return { done: true };
      return new Promise<{ done: boolean; value?: Uint8Array }>((r) => (release = r));
    }),
    cancel,
  };
  return { reader, response: { ok: true, status: 200, headers: new Headers(), body: { getReader: () => reader } } };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => fetchMock.mockReset());

describe("openSse", () => {
  it("sends the cookie and x-client, parses events split across chunks, skips heartbeats", async () => {
    const { response } = body([
      bytes(": heartbeat\n\nda"),
      bytes('ta: {"status":"heard"}\r'),
      bytes("\n\nevent: done\ndata: a\ndata: b\n\n"),
    ]);
    fetchMock.mockResolvedValueOnce(response);
    const events: SseEvent[] = [];
    const onEnd = jest.fn();
    openSse("/api/captures/c1/events", { onEvent: (e) => events.push(e), onEnd });
    await flush();
    await flush();

    const [url, init] = fetchMock.mock.calls[0] as [string, { headers: Headers; credentials: string }];
    expect(url).toMatch(/\/api\/captures\/c1\/events$/);
    expect(init.headers.get("cookie")).toBe("storelah.session=abc");
    expect(init.headers.get("x-client")).toBe("ios");
    expect(init.headers.get("accept")).toBe("text/event-stream");
    expect(init.credentials).toBe("omit");
    expect(events).toEqual([{ data: '{"status":"heard"}' }, { event: "done", data: "a\nb" }]);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("decodes a multi-byte character split between reads", async () => {
    const euro = bytes("data: €\n\n");
    const { response } = body([euro.slice(0, 7), euro.slice(7)]);
    fetchMock.mockResolvedValueOnce(response);
    const events: SseEvent[] = [];
    openSse("/x", { onEvent: (e) => events.push(e) });
    await flush();
    await flush();
    expect(events).toEqual([{ data: "€" }]);
  });

  it("reports retry: intervals", async () => {
    const { response } = body([bytes("retry: 2500\n\n")]);
    fetchMock.mockResolvedValueOnce(response);
    const onRetry = jest.fn();
    openSse("/x", { onEvent: jest.fn(), onRetry });
    await flush();
    await flush();
    expect(onRetry).toHaveBeenCalledWith(2500);
  });

  it("close() aborts the request, cancels the reader and silences callbacks", async () => {
    const { reader, response } = body([bytes("data: 1\n\n")], true);
    fetchMock.mockResolvedValueOnce(response);
    const events: SseEvent[] = [];
    const onEnd = jest.fn();
    const onError = jest.fn();
    const conn = openSse("/x", { onEvent: (e) => events.push(e), onEnd, onError });
    await flush();
    await flush();
    conn.close();
    await flush();
    const init = fetchMock.mock.calls[0][1] as { signal: AbortSignal };
    expect(init.signal.aborted).toBe(true);
    expect(reader.cancel).toHaveBeenCalled();
    expect(events).toEqual([{ data: "1" }]);
    expect(onEnd).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it("an already-aborted signal never fetches", async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    openSse("/x", { onEvent: jest.fn(), signal: ctrl.signal });
    await flush();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a failed response is an ApiFailure; a dropped connection is a retry", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "Sign in to continue." }), { status: 401 }));
    fetchMock.mockRejectedValueOnce(new TypeError("Network request failed"));
    const errors: ApiFailure[] = [];
    openSse("/x", { onEvent: jest.fn(), onError: (e) => errors.push(e) });
    openSse("/y", { onEvent: jest.fn(), onError: (e) => errors.push(e) });
    await flush();
    await flush();
    expect(errors.map((e) => [e.status, e.action])).toEqual(
      expect.arrayContaining([
        [401, "signIn"],
        [0, "retry"],
      ]),
    );
  });
});

describe("readLines", () => {
  it("splits LF and CRLF lines across chunks and keeps a last unterminated line", async () => {
    const { response } = body([bytes("a\r\nb"), bytes("c\nd")]);
    const lines: string[] = [];
    await readLines(response, (l) => lines.push(l));
    expect(lines).toEqual(["a", "bc", "d"]);
  });
});
