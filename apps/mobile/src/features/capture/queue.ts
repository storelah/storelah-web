// The capture queue on this phone: the shared queue-core (packages/shared/src/capture/queue-core.ts, the same rules
// and card states as the web) bound to the signed-in user's outbox, the network, the capture event stream, AppState
// and expo-network. One queue per user: switching accounts drops the old one, and only the current user's entries are
// read, sent or reported. `resume()` runs on bind, whenever the app comes back to the foreground and when the
// connection returns, so unsent entries go out and captures that finished while away get their card.
//
// A recording is filed by its path, `queue.submit({ kind: "voice", file: { uri, type }, appId })`: the outbox moves the
// file into its own folder and the transport sends it from there, so its bytes are never held in memory or the table.
import * as Crypto from "expo-crypto";
import * as Network from "expo-network";
import { useEffect, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import {
  createCaptureQueue,
  type CaptureCard,
  type CaptureChangedDetail,
  type CaptureLook,
  type CaptureQueue,
  type CaptureQueueDeps,
  type PendingRow,
  type UploadReply,
} from "@storelah/shared/capture/queue-core";

import { isOnline } from "@/lib/api/lifecycle";
import { registerOutbox } from "@/lib/auth/sign-out";
import { savedRecords, useFreshStore } from "@/store/fresh";
import { usePendingStore } from "@/store/pending";

import { followCapture } from "./follow";
import { locateCapture } from "./location";
import { createOutboxStore, type OutboxStore } from "./outbox-store";
import { getCapture, uploadCapture } from "./transport";

export type { CaptureCard };

const changed = new Set<(detail: CaptureChangedDetail) => void>();

/** Runs `cb` whenever a capture was accepted (`final` false) or reached its outcome (`final` true). */
export function onCaptureChanged(cb: (detail: CaptureChangedDetail) => void): () => void {
  changed.add(cb);
  return () => void changed.delete(cb);
}

/** Resolves at the next network change that has a connection. */
function online(): Promise<void> {
  return new Promise((resolve) => {
    const sub = Network.addNetworkStateListener((s) => {
      if (!isOnline(s)) return;
      sub.remove();
      resolve();
    });
  });
}

/** Resolves when the app is in the foreground (polling pauses in the background). */
function visible(): Promise<void> {
  if (AppState.currentState === "active") return Promise.resolve();
  return new Promise((resolve) => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active") return;
      sub.remove();
      resolve();
    });
  });
}

export const MOBILE_CLOCK: CaptureQueueDeps["clock"] = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  online,
  visible,
};

export type MobileQueueOptions = Partial<Pick<CaptureQueueDeps, "transport" | "follow" | "clock" | "randomBytes">> & {
  store?: OutboxStore;
  /** Attaches the phone's position to a settled capture whose table keeps a place (./location.ts); true when it did. */
  locate?: typeof locateCapture;
};

/** What a closed queue's network answers: signed out, so a sender or poller still waiting stops and keeps its entry. */
const CLOSED_UPLOAD: UploadReply = { status: 401, json: null };
const CLOSED_LOOK: CaptureLook = { status: 401, view: null };

/**
 * The queue for one user, with the phone's pieces (each replaceable, for tests). `close()` cuts it off the network for
 * good: the shared queue has no stop, and a sender sleeping out a retry (up to a server's Retry-After) would otherwise
 * wake after sign-out or an account switch and send this user's entry with whoever's cookie is on the phone by then.
 * Once closed, uploads and polls answer 401 (the queue's "signed out": the entry stays in this user's outbox for their
 * next sign-in), open event streams end, and nothing more is announced.
 */
export function createMobileQueue(userId: string, o: MobileQueueOptions = {}) {
  const store = o.store ?? createOutboxStore(userId);
  const transport = o.transport ?? { upload: uploadCapture, get: getCapture };
  const follow = o.follow ?? followCapture;
  const locate = o.locate ?? locateCapture;
  let closed = false;
  const streams = new Set<() => void>();
  const queue = createCaptureQueue({
    store,
    transport: {
      upload: (item) => (closed ? Promise.resolve(CLOSED_UPLOAD) : transport.upload(item)),
      get: (captureId) => (closed ? Promise.resolve(CLOSED_LOOK) : transport.get(captureId)),
    },
    follow: {
      open(captureId, on) {
        if (closed) return null;
        // Ended by close(): reported as closed for good, so the queue gives the stream up and polls (which answers 401).
        const end = () => on.error(true);
        const shut = follow.open(captureId, on);
        if (!shut) return null;
        streams.add(end);
        return () => {
          streams.delete(end);
          shut();
        };
      },
    },
    emit: (detail) => {
      if (!closed) changed.forEach((cb) => cb(detail));
    },
    clock: o.clock ?? MOBILE_CLOCK,
    randomBytes: o.randomBytes ?? ((n) => Crypto.getRandomBytes(n)),
    // A table with a place: the phone's position once the entry is in, then the data refreshes to show it.
    settled: (captureId, view, createdAt) => {
      if (closed) return;
      void locate(captureId, view, createdAt)
        .then((located) => {
          if (located && !closed) changed.forEach((cb) => cb({ final: true }));
        })
        .catch(() => {});
    },
  });
  const close = () => {
    closed = true;
    [...streams].forEach((end) => end());
  };
  return { userId, store, queue, close };
}

type Bound = ReturnType<typeof createMobileQueue> & { dispose: () => void };
let bound: Bound | null = null;

/** Mirrors the queue's routed rows into the pending store ("Saving…" rows in My data). */
function bridgePending(queue: CaptureQueue): () => void {
  let last: PendingRow[] = queue.pending();
  return queue.subscribe(() => {
    const next = queue.pending();
    if (next === last) return;
    const { add, settle } = usePendingStore.getState();
    for (const p of next) if (!last.some((l) => l.captureId === p.captureId)) add(p);
    for (const p of last) if (!next.some((n) => n.captureId === p.captureId)) settle(p.captureId);
    last = next;
  });
}

/** Marks the entries a capture just saved as new, so their rows offer an × for a moment (store/fresh.ts). */
function bridgeFresh(queue: CaptureQueue): () => void {
  // Each entry once: one removed (or long since saved) is not marked again while its card stays.
  const seen = new Set<string>();
  return queue.subscribe(() => {
    const ids = savedRecords(queue.snapshot()).filter((id) => !seen.has(id));
    if (ids.length === 0) return;
    ids.forEach((id) => seen.add(id));
    useFreshStore.getState().mark(ids, Date.now());
  });
}

/** Binds (or returns) the queue of `userId`, dropping another user's. */
export function bindCaptureQueue(userId: string, o?: MobileQueueOptions): CaptureQueue {
  if (bound?.userId === userId) return bound.queue;
  bound?.dispose();
  const made = createMobileQueue(userId, o);
  const resume = () => void made.queue.resume().catch(() => {});
  const subs = [
    AppState.addEventListener("change", (s) => s === "active" && resume()),
    Network.addNetworkStateListener((s) => isOnline(s) && resume()),
  ];
  const unbridge = bridgePending(made.queue);
  const unfresh = bridgeFresh(made.queue);
  const unregister = registerOutbox({
    pendingCount: () => made.store.pendingCount(),
    wipe: async () => {
      await made.store.wipe();
      if (bound?.queue === made.queue) unbind();
    },
  });
  bound = {
    ...made,
    dispose: () => {
      made.close();
      subs.forEach((s) => s.remove());
      unbridge();
      unfresh();
      unregister();
    },
  };
  resume();
  return made.queue;
}

/** Whether the bound queue follows this capture (and announces its outcome), so a list need not follow it too. */
export function isFollowing(captureId: string): boolean {
  return bound?.queue.isFollowing(captureId) ?? false;
}

/**
 * Follows one capture over GET /api/captures/:id/events on one of the bound queue's stream slots (shared by the dock
 * and the lists: past MAX_STREAMS a capture is polled instead; ended by the queue's close on sign-out or an account
 * switch). Returns the close, or null (no queue bound, or no slot free): poll instead.
 */
export function openCaptureStream(...args: Parameters<CaptureQueue["openCaptureStream"]>): (() => void) | null {
  return bound?.queue.openCaptureStream(...args) ?? null;
}

/** Drops the bound queue (sign-out, account switch). Its cards go with it. */
export function unbindCaptureQueue(): void {
  unbind();
}

function unbind() {
  bound?.dispose();
  bound = null;
}

const noCards: CaptureCard[] = [];
const noSubscribe = () => () => {};

/** The queue of the signed-in user (bound on first use), or null while no one is. */
export function useCaptureQueue(userId: string | undefined): CaptureQueue | null {
  const queue = userId ? bindCaptureQueue(userId) : null;
  useEffect(() => {
    if (!userId) unbind();
  }, [userId]);
  return queue;
}

/** The queue's cards, oldest first; re-renders on every change. */
export function useCaptureCards(queue: CaptureQueue | null): CaptureCard[] {
  return useSyncExternalStore(
    queue?.subscribe ?? noSubscribe,
    queue?.snapshot ?? (() => noCards),
    queue?.serverSnapshot ?? (() => noCards),
  );
}
