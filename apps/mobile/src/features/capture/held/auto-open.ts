// A capture held because its app was unclear opens the held sheet by itself (web CaptureDock), once, while the person
// is here. So does one held in its table because its details could not be read at all (unreadHold: the LLM failed on
// every attempt, every field empty), which the sheet asks to fill in ("What should be saved?"); the phone alone does
// this, the web's dock still opens only for an unclear app. Either way: not one reported later (`late`), and not over a recording or the text field (it waits until the dock is
// idle). One sheet at a time: while one is open the next waits, and opens once that one closes. Only for a session
// that can settle it: the held route (app/held/[id].tsx) shows its sheet to a writable session alone and sends any
// other back through the gate, so opening it there would only bounce the person through "/".
import { router, type Href } from "expo-router";
import { useEffect } from "react";
import { create } from "zustand";

import { unreadHold } from "@storelah/shared/capture/held-reason";
import type { CaptureCard } from "@storelah/shared/capture/queue-core";

import { useSession } from "@/lib/auth/session";

type HeldSheetState = {
  /** Card keys already offered a sheet: each opens once, however it was closed. */
  offered: string[];
  /** The capture whose held route is up, or was just pushed: the one-sheet slot. */
  open: string | null;
  offer: (key: string) => void;
  setOpen: (captureId: string | null) => void;
};

export const useHeldSheetStore = create<HeldSheetState>((set) => ({
  offered: [],
  open: null,
  offer: (key) => set((s) => (s.offered.includes(key) ? s : { offered: [...s.offered, key] })),
  setOpen: (open) => set({ open }),
}));

/**
 * Takes the one-sheet slot for `captureId` and returns its release, which frees the slot only while it is still this
 * capture's. The held route holds it for as long as it is up, whatever it shows, so the slot never outlives it.
 */
export function claimHeldSheet(captureId: string): () => void {
  useHeldSheetStore.getState().setOpen(captureId);
  return () => {
    const { open, setOpen } = useHeldSheetStore.getState();
    if (open === captureId) setOpen(null);
  };
}

/** The held sheet of a capture; `key` is its dock card, so settling it there turns that card filed. */
export const heldHref = (captureId: string, key?: string): Href =>
  `/held/${encodeURIComponent(captureId)}${key ? `?key=${encodeURIComponent(key)}` : ""}` as Href;

/** The card a routed entry's own ending card (`<key>:final`, queue-core's settle) stands for, when it is one. */
const FINAL_SUFFIX = ":final";

/**
 * Whether a card was reported on a later visit: its own flag, or, for a routed entry's ending card (which the queue
 * makes without one), its routed card's.
 */
function reportedLate(c: CaptureCard, cards: readonly CaptureCard[]): boolean {
  if (c.late) return true;
  if (!c.key.endsWith(FINAL_SUFFIX)) return false;
  const routed = c.key.slice(0, -FINAL_SUFFIX.length);
  return !!cards.find((o) => o.key === routed)?.late;
}

/** Held for its app, or held in its table with nothing of it read (unreadHold). */
const opensItself = (c: CaptureCard) =>
  !!c.held || (c.needs === "details" && !!c.result && unreadHold(c.result.capture));

/**
 * The next card whose sheet should open by itself: held for its app or unread in its table, here and now, not offered
 * yet.
 */
export function nextHeld(cards: readonly CaptureCard[], offered: readonly string[]): CaptureCard | undefined {
  return cards.find(
    (c) => opensItself(c) && !!c.captureId && !!c.result && !offered.includes(c.key) && !reportedLate(c, cards),
  );
}

/**
 * Opens the held sheet for the next held card while `idle` (the dock is neither recording nor typing) and the session
 * can settle it ("ready", the held route's own gate). A held card that comes back to a read-only session waits.
 */
export function useHeldAutoOpen(cards: readonly CaptureCard[], idle: boolean): void {
  const writable = useSession().state === "ready";
  const open = useHeldSheetStore((s) => s.open);
  const offered = useHeldSheetStore((s) => s.offered);
  const next = nextHeld(cards, offered);
  const captureId = next?.captureId;
  const key = next?.key;
  useEffect(() => {
    if (!captureId || !key || open || !idle || !writable) return;
    // Read live, not from this render: an effect run again in the same commit (StrictMode in a dev build) would
    // otherwise see the slot still free and push a second sheet over the first.
    const { offer, setOpen, open: taken, offered: done } = useHeldSheetStore.getState();
    if (taken || done.includes(key)) return;
    offer(key);
    // The slot is taken now, before the route mounts (the route takes it over and frees it however it ends): the next
    // held card waits for this one instead of opening a second sheet in the same frame.
    setOpen(captureId);
    router.push(heldHref(captureId, key));
  }, [captureId, key, open, idle, writable]);
}
