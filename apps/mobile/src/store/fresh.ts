// Fresh rows: entries a capture on this phone has just saved. Where such an entry's row first appears (Home's Today
// card, the app page's tables) it offers a small × for FRESH_MS, so a capture that was wrongly heard can be taken back
// at once. The capture queue marks each saved capture's records here (features/capture/queue.ts); an entry whose row
// shows up later than FRESH_WINDOW_MS after its save is no longer new and offers nothing.
import { useEffect, useState } from "react";
import { create } from "zustand";

import type { CaptureCard } from "@storelah/shared/capture/queue-core";

/** How long a new row offers its ×. */
export const FRESH_MS = 3_000;
/** How long after its save a row still counts as new when it first appears (Home waits for its list to refetch). */
export const FRESH_WINDOW_MS = 10_000;

type Fresh = {
  /** Record id → when its capture was saved (ms). */
  saved: Readonly<Record<string, number>>;
  mark: (ids: readonly string[], at: number) => void;
  /** The entry was removed (or is no longer new): its row offers nothing more. */
  forget: (id: string) => void;
  clear: () => void;
};

export const useFreshStore = create<Fresh>()((set) => ({
  saved: {},
  mark: (ids, at) =>
    set((s) => {
      const next = ids.filter((id) => !(id in s.saved));
      if (next.length === 0) return s;
      const saved: Record<string, number> = {};
      // Old marks are dropped as new ones come, so the map never grows past a few entries.
      for (const [id, t] of Object.entries(s.saved)) if (at - t <= FRESH_WINDOW_MS) saved[id] = t;
      for (const id of next) saved[id] = at;
      return { saved };
    }),
  forget: (id) =>
    set((s) => {
      if (!(id in s.saved)) return s;
      const saved = { ...s.saved };
      delete saved[id];
      return { saved };
    }),
  clear: () => set({ saved: {} }),
}));

/** The records of the cards that were just saved live (not reported on a later visit). */
export function savedRecords(cards: readonly CaptureCard[]): string[] {
  return cards.flatMap((c) => (c.state === "filed" && !c.late && c.result ? c.result.capture.recordIds : []));
}

/**
 * Whether the row of entry `id` offers its × now: from when it appears (or is marked, if that comes after) for
 * FRESH_MS, if its capture was saved no longer than FRESH_WINDOW_MS ago.
 */
export function useFreshRow(id: string): boolean {
  const at = useFreshStore((s) => s.saved[id]);
  // When the row appeared: one that shows up long after the save is not new any more.
  const [mountedAt] = useState(Date.now);
  /** The save whose × has had its moment. */
  const [ended, setEnded] = useState<number | null>(null);
  const shown = at != null && at !== ended && mountedAt - at <= FRESH_WINDOW_MS;
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setEnded(at), FRESH_MS);
    return () => clearTimeout(timer);
  }, [shown, at]);
  return shown;
}
