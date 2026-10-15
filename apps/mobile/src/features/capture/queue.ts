// The capture queue on this phone: the shared queue-core (packages/shared/src/capture/queue-core.ts, the same rules
// and card states as the web) bound to the signed-in user's outbox, the network, the capture event stream, AppState
// and expo-network. One queue per user: switching accounts drops the old one, and only the current user's entries are
// read, sent or reported. `resume()` runs on bind, whenever the app comes back to the foreground and when the
// connection returns, so unsent entries go out and captures that finished while away get their card.
import * as Crypto from "expo-crypto";
import * as Network from "expo-network";
import { useEffect, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import {
  createCaptureQueue,
  type CaptureCard,
  type CaptureChangedDetail,
  type CaptureQueue,
  type CaptureQueueDeps,
  type PendingRow,
} from "@storelah/shared/capture/queue-core";

import { registerOutbox } from "@/lib/auth/sign-out";
import { usePendingStore } from "@/store/pending";

import { followCapture } from "./follow";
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
      if (!s.isConnected || s.isInternetReachable === false) return;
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
};

/** The queue for one user, with the phone's pieces (each replaceable, for tests). */
export function createMobileQueue(userId: string, o: MobileQueueOptions = {}) {
  const store = o.store ?? createOutboxStore(userId);
  const queue = createCaptureQueue({
    store,
    transport: o.transport ?? { upload: uploadCapture, get: getCapture },
    follow: o.follow ?? followCapture,
    emit: (detail) => changed.forEach((cb) => cb(detail)),
    clock: o.clock ?? MOBILE_CLOCK,
    randomBytes: o.randomBytes ?? ((n) => Crypto.getRandomBytes(n)),
  });
  return { userId, store, queue };
}

type Bound = ReturnType<typeof createMobileQueue> & { dispose: () => void };
let bound: Bound | null = null;

/** Mirrors the queue's routed rows into the pending store ("Filling in…" rows in My data). */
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

/** Binds (or returns) the queue of `userId`, dropping another user's. */
export function bindCaptureQueue(userId: string, o?: MobileQueueOptions): CaptureQueue {
  if (bound?.userId === userId) return bound.queue;
  bound?.dispose();
  const made = createMobileQueue(userId, o);
  const resume = () => void made.queue.resume().catch(() => {});
  const subs = [
    AppState.addEventListener("change", (s) => s === "active" && resume()),
    Network.addNetworkStateListener((s) => s.isConnected && s.isInternetReachable !== false && resume()),
  ];
  const unbridge = bridgePending(made.queue);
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
      subs.forEach((s) => s.remove());
      unbridge();
      unregister();
    },
  };
  resume();
  return made.queue;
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
