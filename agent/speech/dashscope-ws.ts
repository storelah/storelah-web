/**
 * The WebSocket plumbing shared by the Qwen realtime STT and TTS adapters. Both speak DashScope's OpenAI-realtime-style
 * protocol on the same endpoint (`/api-ws/v1/realtime?model=…`, Bearer key in the handshake), so connecting, turning
 * handshake failures into LiveKit's retryable / non-retryable errors and reading events in order live here once.
 *
 * `ws` rather than the global WebSocket because DashScope authenticates with an `Authorization` header, which the
 * WHATWG WebSocket constructor cannot send.
 */
import { APIConnectionError, APIError, APIStatusError, APITimeoutError } from "@livekit/agents";
import { WebSocket } from "ws";

/** A server event: every one carries `type`; the rest depends on it. */
export type ServerEvent = { type: string; [key: string]: unknown };

/**
 * `wss://<host>/api-ws/v1/realtime?model=<model>` from the HTTPS base URL the rest of the app uses
 * (`DASHSCOPE_BASE_URL`: the international `dashscope-intl.aliyuncs.com` or a workspace `*.maas.aliyuncs.com` domain).
 */
export function realtimeUrl(baseUrl: string, model: string): string {
  const url = new URL(baseUrl);
  url.protocol = url.protocol === "http:" ? "ws:" : "wss:";
  url.pathname = "/api-ws/v1/realtime";
  url.search = "";
  url.searchParams.set("model", model);
  return url.toString();
}

let seq = 0;
/** Every client event needs an `event_id` unique within its session; a process-wide counter is enough. */
export function eventId(): string {
  seq = (seq + 1) % Number.MAX_SAFE_INTEGER;
  return `event_${Date.now().toString(36)}_${seq}`;
}

/** Sends one client event; a socket that is no longer open is reported as a retryable connection error. */
export function sendEvent(ws: WebSocket, event: { type: string; [key: string]: unknown }): void {
  if (ws.readyState !== WebSocket.OPEN) throw new APIConnectionError({ message: `DashScope socket is not open (${event.type})` });
  ws.send(JSON.stringify({ event_id: eventId(), ...event }));
}

/** Closes without throwing and without leaving an unhandled `error` listener behind. */
export function safeClose(ws: WebSocket): void {
  ws.on("error", () => {});
  try {
    if (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN) ws.close();
  } catch {
    // already gone
  }
}

/**
 * Opens the socket. A 401/403 handshake (bad key) is not retryable; a 429 or 5xx is; network errors and timeouts are.
 * The key never appears in an error message.
 */
export async function connectRealtime(opts: { baseUrl: string; model: string; apiKey: string; timeoutMs: number; signal?: AbortSignal }): Promise<WebSocket> {
  if (opts.signal?.aborted) throw new APIConnectionError({ message: "aborted before connecting", options: { retryable: false } });
  const ws = new WebSocket(realtimeUrl(opts.baseUrl, opts.model), {
    headers: { Authorization: `Bearer ${opts.apiKey}` },
    handshakeTimeout: opts.timeoutMs,
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new APITimeoutError({ message: `DashScope ${opts.model} connect timed out` })), opts.timeoutMs);
      const onAbort = () => reject(new APIConnectionError({ message: "aborted while connecting", options: { retryable: false } }));
      opts.signal?.addEventListener("abort", onAbort, { once: true });
      const done = () => {
        clearTimeout(timer);
        opts.signal?.removeEventListener("abort", onAbort);
      };
      ws.once("open", () => {
        done();
        resolve();
      });
      ws.once("unexpected-response", (_req, res) => {
        done();
        const statusCode = res.statusCode ?? -1;
        reject(
          new APIStatusError({
            message: `DashScope ${opts.model} handshake rejected with HTTP ${statusCode}`,
            options: { statusCode, retryable: statusCode === 429 || statusCode >= 500 },
          }),
        );
      });
      ws.once("error", (err) => {
        done();
        reject(new APIConnectionError({ message: `DashScope ${opts.model} connect failed: ${err.message}` }));
      });
      ws.once("close", (code) => {
        done();
        reject(new APIConnectionError({ message: `DashScope ${opts.model} closed before open (code ${code})` }));
      });
    });
  } catch (e) {
    safeClose(ws);
    throw e;
  }
  ws.removeAllListeners("unexpected-response");
  ws.removeAllListeners("close");
  ws.removeAllListeners("error");
  ws.on("error", () => {}); // surfaced through the reader's close handling instead of crashing the process
  return ws;
}

/**
 * Turns a DashScope `error` event into a LiveKit error. Rate limiting and server-side failures may succeed on retry;
 * anything the server calls an invalid request (bad voice, bad parameter) will not.
 */
export function errorFromEvent(model: string, ev: ServerEvent): APIError {
  const err = (ev.error ?? {}) as { code?: string; message?: string; type?: string };
  const message = `DashScope ${model}: ${err.code ?? "error"} ${err.message ?? ""}`.trim();
  const retryable = /rate limit|throttl|internal|timeout|unavailable/i.test(`${err.code} ${err.message} ${err.type}`);
  return new APIError(message, { retryable });
}

/**
 * Reads server events in arrival order until the socket closes. Messages that arrive while the consumer is busy are
 * queued, never dropped. The iterator ends on close; `closeCode` then says why.
 */
export class EventReader implements AsyncIterable<ServerEvent> {
  private queue: ServerEvent[] = [];
  private wake: (() => void) | null = null;
  private ended = false;
  closeCode: number | null = null;
  closeReason = "";

  constructor(ws: WebSocket) {
    ws.on("message", (data) => {
      try {
        this.queue.push(JSON.parse(data.toString()) as ServerEvent);
      } catch {
        return; // not JSON: nothing in this protocol is binary
      }
      this.notify();
    });
    ws.on("close", (code, reason) => {
      this.closeCode = code;
      this.closeReason = reason.toString();
      this.ended = true;
      this.notify();
    });
  }

  private notify() {
    const w = this.wake;
    this.wake = null;
    w?.();
  }

  /** Ends iteration early (e.g. on abort) without waiting for the socket to close; queued events are dropped. */
  stop() {
    this.ended = true;
    this.queue = [];
    this.notify();
  }

  /**
   * Queues a client-side marker (type `local.*`) behind the server events already received, so one consumer loop can
   * react to "the sender finished" in order with the server's events instead of racing two promises.
   */
  inject(ev: ServerEvent) {
    this.queue.push(ev);
    this.notify();
  }

  async *[Symbol.asyncIterator](): AsyncIterator<ServerEvent> {
    while (true) {
      if (this.queue.length > 0) {
        yield this.queue.shift()!;
        continue;
      }
      if (this.ended) return;
      await new Promise<void>((resolve) => (this.wake = resolve));
    }
  }
}

/**
 * Sends `session.update` as the first event and waits for `session.updated`. Both realtime services reject a second
 * `session.update` once audio or text has flowed (verified: "session already started", then the socket closes), so a
 * session is configured exactly once, here.
 */
export async function configureSession(ws: WebSocket, reader: EventReader, model: string, session: Record<string, unknown>, timeoutMs: number): Promise<void> {
  sendEvent(ws, { type: "session.update", session });
  const timer = setTimeout(() => reader.inject({ type: "local.timeout" }), timeoutMs);
  try {
    for await (const ev of reader) {
      if (ev.type === "session.updated") return;
      if (ev.type === "error") throw errorFromEvent(model, ev);
      if (ev.type === "local.timeout") throw new APITimeoutError({ message: `DashScope ${model} session.update timed out` });
    }
    throw new APIConnectionError({ message: `DashScope ${model} closed during setup (code ${reader.closeCode}${reader.closeReason ? `: ${reader.closeReason}` : ""})` });
  } finally {
    clearTimeout(timer);
  }
}
