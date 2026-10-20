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
 *
 * One queue per signed-in user, as on the phone (apps/mobile/src/features/capture/queue.ts): the record button binds the
 * member's (`bind(userId)`), which reads, sends and reports only that user's outbox entries (ownedStore); every account
 * on this browser shares the IndexedDB outbox. Signing out or switching account closes the old queue, so a sender
 * waiting out a retry never sends one user's entry with the next user's cookie; it stays in the outbox for its owner.
 */
import {
  CAPTURE_CHANGED,
  createCaptureQueue,
  ownedStore,
  type CaptureCard,
  type CaptureChangedDetail,
  type CaptureLook,
  type CaptureQueue,
  type PendingRow,
  type UploadReply,
} from "@storelah/shared/capture/queue-core";
import type { CaptureResponse } from "@storelah/shared/domain/dto";
import { attachBrowserLocation } from "./device-location";
import { canKeepalive, OWNER_HEADER, recordedAt, type OutboxItem } from "./outbox-core";
import { allItems, deleteItem, putItem, registerOutboxWorker, requestBackgroundSync, updateItem } from "./outbox";
import { localeHeaders } from "@storelah/shared/capture/locale";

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

/** POST one item for `owner` (OWNER_HEADER: the server refuses it if someone else is signed in by now). */
async function upload(item: OutboxItem, owner: string): Promise<UploadReply> {
  let body: FormData | string;
  if (item.kind === "voice") {
    const form = new FormData();
    form.append("audio", new Blob([item.audio ?? new ArrayBuffer(0)], { type: item.mime ?? "audio/wav" }), "capture.wav");
    if (item.appId) form.append("appId", item.appId);
    form.append("key", item.key);
    const at = recordedAt(item);
    if (at) form.append("recordedAt", at);
    body = form;
  } else {
    // recordedAt: the entry is dated from when it was made, not from when this upload arrives, and a late upload is
    // never tagged with where the browser is by then (locate.ts).
    body = JSON.stringify({ text: item.text, appId: item.appId, key: item.key, recordedAt: recordedAt(item) });
  }
  const res = await fetch("/api/capture", {
    method: "POST",
    // The key also as a header: the server answers a resend of a stored entry before counting it against the rate
    // limit (src/app/api/capture/route.ts).
    // The device's locale and time zone too: the tenant's first capture adopts them (src/lib/ingest/locale.ts).
    headers: {
      ...(typeof body === "string" ? { "content-type": "application/json" } : {}),
      "x-capture-key": item.key,
      [OWNER_HEADER]: owner,
      ...localeHeaders(),
    },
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

/** What a closed queue's network answers: signed out, so a sender or poller still waiting stops and keeps its entry. */
const CLOSED_UPLOAD: UploadReply = { status: 401, json: null };
const CLOSED_LOOK: CaptureLook = { status: 401, view: null };

/**
 * The queue of one user. `close()` cuts it off for good (the shared queue has no stop): uploads and polls answer 401
 * (kept for the owner's next sign-in), open event streams end, nothing more is announced or woken.
 */
function createUserQueue(userId: string) {
  let closed = false;
  const streams = new Set<() => void>();
  const queue = createCaptureQueue({
    store: ownedStore({ all: allItems, put: putItem, update: updateItem, delete: deleteItem }, userId),
    transport: {
      upload: (item) => (closed ? Promise.resolve(CLOSED_UPLOAD) : upload(item, userId)),
      get: (captureId) => (closed ? Promise.resolve(CLOSED_LOOK) : get(captureId)),
    },
    follow: {
      open(captureId, on) {
        if (closed || typeof EventSource === "undefined") return null;
        const es = new EventSource(`/api/captures/${captureId}/events`);
        es.onmessage = (e) => on.message(e.data as string);
        es.onerror = () => on.error(es.readyState === EventSource.CLOSED);
        // Ended by close(): reported as closed for good, so the queue gives the stream up and polls (which answers 401).
        const end = () => on.error(true);
        streams.add(end);
        return () => {
          streams.delete(end);
          es.close();
        };
      },
    },
    emit: (detail) => {
      if (!closed && typeof window !== "undefined") window.dispatchEvent(new CustomEvent<CaptureChangedDetail>(CAPTURE_CHANGED, { detail }));
    },
    clock: { now: () => Date.now(), sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)), online, visible },
    randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
    wake: () => void (closed || requestBackgroundSync()),
    // A capture filed into a table with a location field gets where the browser is, if it was made just now.
    settled: (captureId, view, createdAt) => {
      if (!closed) void attachBrowserLocation(captureId, view, createdAt).catch(() => {});
    },
  });
  const unsubscribe = queue.subscribe(changed);
  const close = () => {
    closed = true;
    unsubscribe();
    [...streams].forEach((end) => end());
  };
  return { userId, queue, close };
}

let bound: ReturnType<typeof createUserQueue> | null = null;
const listeners = new Set<() => void>();
function changed() {
  listeners.forEach((l) => l());
}
const NO_CARDS: CaptureCard[] = [];
const NO_PENDING: PendingRow[] = [];
let started = false;

export const captureQueue = {
  /** Binds the signed-in member's queue (the record button does, on every page), closing another user's. */
  bind(userId: string) {
    if (bound?.userId === userId) return;
    bound?.close();
    bound = createUserQueue(userId);
    changed();
  },
  /** Signing out: the queue stops; its unsent entries stay in the outbox for that user's next sign-in. */
  unbind() {
    if (!bound) return;
    bound.close();
    bound = null;
    changed();
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  snapshot: () => bound?.queue.snapshot() ?? NO_CARDS,
  serverSnapshot: () => NO_CARDS,
  /** Entries routed into a table and still being filled in (same subscribe). */
  pending: () => bound?.queue.pending() ?? NO_PENDING,
  serverPending: () => NO_PENDING,
  dismiss: (key: string) => bound?.queue.dismiss(key),
  /** Reads a card's capture again and shows its outcome: a held capture settled in the drawer becomes filed. */
  recheck: async (key: string) => bound?.queue.recheck(key),
  /** Records an entry in the outbox and starts sending it. Returns at once; the card appears immediately. */
  submit: async (entry: Parameters<CaptureQueue["submit"]>[0]) => bound?.queue.submit(entry),

  /** Sends what is unsent and follows what is unfinished. Safe to call often (load, online, visible). */
  async resume() {
    if (typeof window === "undefined" || !bound) return;
    if (!started) {
      started = true;
      void registerOutboxWorker();
      window.addEventListener("online", () => void captureQueue.resume());
      document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void captureQueue.resume());
    }
    await bound.queue.resume();
  },
};

/**
 * Follows one capture over GET /api/captures/:id/events on one of this tab's stream slots (shared by the record button
 * and the lists: past three a capture is polled instead). Returns the close, or null: poll instead.
 */
export const openCaptureStream: CaptureQueue["openCaptureStream"] = (...args) => bound?.queue.openCaptureStream(...args) ?? null;

/** This page's record button follows this capture (and announces its outcome): a list need not follow it too. */
export const isFollowing = (captureId: string) => bound?.queue.isFollowing(captureId) ?? false;
