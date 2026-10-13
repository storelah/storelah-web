import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { subscribeCapture, type CaptureEvent } from "@/lib/ingest/capture-events";
import { captureView, type CaptureView } from "@/lib/ingest/capture-jobs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A comment line now and then, so proxies and the browser keep an idle stream open. */
const HEARTBEAT_MS = 15_000;
/**
 * The row is read again this often on its own: for a job running on another replica (whose updates never reach this
 * process's bus) and as a safety net should a published update be lost.
 */
const RECHECK_MS = 10_000;
/** A stream is closed after this long; the browser's EventSource reconnects by itself and gets the state at once. */
const MAX_OPEN_MS = 5 * 60_000;

const encoder = new TextEncoder();
const isFinal = (v: CaptureView) => v.capture.status !== "processing";

/**
 * GET -> text/event-stream: one capture as the record button's card follows it, pushed instead of polled. Scoped like
 * GET /api/captures/:id (signed in and admitted, the capture found within the person's own workspace, else 404 before
 * any stream). Every message (`data:`) is the same JSON as that GET: first the current state at once (so nothing that
 * happened before connecting is missed), then each change the capture job publishes as it happens (the step, the
 * transcript; src/lib/ingest/capture-events.ts), then the final view, after which the stream closes. A ": heartbeat"
 * comment every 15 s keeps it open; it also closes when the browser goes away, and after 5 minutes (EventSource
 * reconnects). The browser falls back to polling GET /api/captures/:id when this says nothing.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/captures/[id]/events">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const tenantId = await currentTenantId();

  // Listening starts before the first read, so an update between the read and the stream is held, not missed.
  const early: CaptureEvent[] = [];
  let deliver: (e: CaptureEvent) => void = (e) => early.push(e);
  const unsubscribe = subscribeCapture(id, (e) => deliver(e));
  let first: CaptureView | null;
  try {
    first = await captureView(tenantId, id);
  } catch (e) {
    unsubscribe();
    throw e;
  }
  if (!first) {
    unsubscribe();
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  let stop = () => unsubscribe();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let current: CaptureView = first;
      let closed = false;
      // An update came from the job in this process: the periodic re-read then only reports a final state, never an
      // older step (the step is published before its row write lands).
      let live = false;
      const write = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          close();
        }
      };
      const send = (view: CaptureView) => {
        current = view;
        write(`data: ${JSON.stringify(view)}\n\n`);
        if (isFinal(view)) close();
      };
      const close = () => {
        if (closed) return;
        closed = true;
        stop();
        try {
          controller.close();
        } catch {}
      };
      const timers = [
        setInterval(() => write(": heartbeat\n\n"), HEARTBEAT_MS),
        setInterval(() => {
          void captureView(tenantId, id)
            .then((view) => {
              if (!view) return close();
              const moved = view.stage !== current.stage || view.transcript !== current.transcript;
              if (isFinal(view) || (!live && moved)) send(view);
            })
            .catch(() => {});
        }, RECHECK_MS),
        setTimeout(() => close(), MAX_OPEN_MS),
      ];
      stop = () => {
        unsubscribe();
        timers.forEach((t) => clearTimeout(t));
        req.signal.removeEventListener("abort", close);
      };
      req.signal.addEventListener("abort", close);
      if (req.signal.aborted) return close();

      deliver = (e) => {
        if (closed) return;
        live = true;
        if (e.type === "final") return send(e.view);
        if (isFinal(current)) return;
        if (e.type === "transcript") return send({ ...current, transcript: e.transcript || current.transcript, capture: { ...current.capture, transcript: e.transcript } });
        send({ ...current, stage: e.stage, stageDetail: e.stageDetail });
      };
      // Reconnect quickly when this stream ends without a final state (MAX_OPEN_MS, a deploy).
      write("retry: 1000\n\n");
      send(first);
      early.splice(0).forEach((e) => deliver(e));
    },
    cancel() {
      stop();
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      // no-transform: a proxy must not compress or hold the stream; X-Accel-Buffering: nginx-style proxies pass it on.
      "cache-control": "no-store, no-transform",
      "x-accel-buffering": "no",
    },
  });
}
