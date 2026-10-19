/**
 * The browser side of a capture, from the moment it is recorded or typed until its result is known: the shared capture
 * queue (packages/shared/src/capture/queue-core.ts, which holds the rules and the states a card goes through) bound to
 * this browser. One instance per page, read by the record button (CaptureDock) through useSyncExternalStore.
 *
 *   outbox      IndexedDB (./outbox), with the service worker's Background Sync as the background sender
 *   upload      POST /api/capture (keepalive when small, the key also as the x-capture-key header)
 *   follow      GET /api/captures/:id/events (EventSource), polled at GET /api/captures/:id when it is unavailable
 *   emit        a `capture:changed` window event: the Notifications page refreshes; on `detail.final` the record button does
 *   clock       timers, the `online` event and the tab's visibility
 *
 * `resume()` (on load, when the connection returns, when the tab becomes visible) sends what the outbox still holds and
 * follows what was sent but not seen finished.
 */
import { CAPTURE_CHANGED, createCaptureQueue, type CaptureChangedDetail, type CaptureLook } from "@storelah/shared/capture/queue-core";
import type { CaptureResponse } from "@storelah/shared/domain/dto";
import { attachBrowserLocation } from "./device-location";
import { canKeepalive, type OutboxItem } from "./outbox-core";
import { allItems, deleteItem, putItem, registerOutboxWorker, requestBackgroundSync, updateItem } from "./outbox";

export { CAPTURE_CHANGED, NEEDS_NOTICE, type CaptureCard, type CaptureChangedDetail, type PendingRow } from "@storelah/shared/capture/queue-core";

/** One promise per wait for the next `online` event / the tab becoming visible, shared by every waiter. */
let nextOnline: Promise<void> | null = null;
let nextVisible: Promise<void> | null = null;
const online = () =>
  (nextOnline ??= new Promise<void>((resolve) =>
    window.addEventListener("online", () => ((nextOnline = null), resolve()), { once: true }),
  ));
function visible(): Promise<void> {
  if (document.visibilityState === "visible") return Promise.resolve();
  return (nextVisible ??= new Promise<void>((resolve) => {
    const on = () => {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", on);
      nextVisible = null;
      resolve();
    };
    document.addEventListener("visibilitychange", on);
  }));
}

async function upload(item: OutboxItem) {
  let body: FormData | string;
  if (item.kind === "voice") {
    const form = new FormData();
    form.append("audio", new Blob([item.audio ?? new ArrayBuffer(0)], { type: item.mime ?? "audio/wav" }), "capture.wav");
    if (item.appId) form.append("appId", item.appId);
    form.append("key", item.key);
    // When it was recorded: a capture uploaded late is never tagged with where the browser is by then (locate.ts).
    form.append("recordedAt", String(item.createdAt));
    body = form;
  } else {
    body = JSON.stringify({ text: item.text, appId: item.appId, key: item.key, recordedAt: item.createdAt });
  }
  const res = await fetch("/api/capture", {
    method: "POST",
    // The key also as a header: the server answers a resend of a stored entry before counting it against the rate
    // limit (src/app/api/capture/route.ts).
    headers: typeof body === "string" ? { "content-type": "application/json", "x-capture-key": item.key } : { "x-capture-key": item.key },
    body,
    // Small entries (every typed one, a second or two of audio) finish even if the page goes away mid-request.
    keepalive: canKeepalive(item),
  });
  const json = (await res.json().catch(() => null)) as { captureId?: unknown; error?: unknown } | null;
  return { status: res.status, json, retryAfter: res.headers.get("retry-after") };
}

async function get(captureId: string): Promise<CaptureLook> {
  const res = await fetch(`/api/captures/${captureId}`, { cache: "no-store" });
  return { status: res.status, view: res.ok ? ((await res.json()) as CaptureResponse) : null };
}

const queue = createCaptureQueue({
  store: { all: allItems, put: putItem, update: updateItem, delete: deleteItem },
  transport: { upload, get },
  follow: {
    open(captureId, on) {
      if (typeof EventSource === "undefined") return null;
      const es = new EventSource(`/api/captures/${captureId}/events`);
      es.onmessage = (e) => on.message(e.data as string);
      es.onerror = () => on.error(es.readyState === EventSource.CLOSED);
      return () => es.close();
    },
  },
  emit: (detail) => {
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<CaptureChangedDetail>(CAPTURE_CHANGED, { detail }));
  },
  clock: { now: () => Date.now(), sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)), online, visible },
  randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
  wake: () => void requestBackgroundSync(),
  settled: (captureId, view, createdAt) => void attachBrowserLocation(captureId, view, createdAt).catch(() => {}),
});

let started = false;

export const captureQueue = {
  subscribe: queue.subscribe,
  snapshot: queue.snapshot,
  serverSnapshot: queue.serverSnapshot,
  /** Entries routed into a table and still being filled in (same subscribe). */
  pending: queue.pending,
  serverPending: queue.serverPending,
  dismiss: queue.dismiss,
  /** Reads a card's capture again and shows its outcome: a held capture settled in the drawer becomes filed. */
  recheck: queue.recheck,
  /** Records an entry in the outbox and starts sending it. Returns at once; the card appears immediately. */
  submit: queue.submit,

  /** Sends what is unsent and follows what is unfinished. Safe to call often (load, online, visible). */
  async resume() {
    if (typeof window === "undefined") return;
    if (!started) {
      started = true;
      void registerOutboxWorker();
      window.addEventListener("online", () => void captureQueue.resume());
      document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void captureQueue.resume());
    }
    await queue.resume();
  },
};

/**
 * Follows one capture over GET /api/captures/:id/events on one of this tab's stream slots (shared by the record button
 * and the lists: past three a capture is polled instead). Returns the close, or null: poll instead.
 */
export const openCaptureStream = queue.openCaptureStream;

/** This page's record button follows this capture (and announces its outcome): a list need not follow it too. */
export const isFollowing = queue.isFollowing;
