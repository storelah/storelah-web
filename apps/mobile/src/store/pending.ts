// Pending rows (web captureQueue.pending): captures this phone has just routed into a table and that are still being
// filled in. The capture flow adds one the moment it knows the table and settles it when the save lands (or fails), so
// "My data" shows a "Filling in…" row at once instead of looking empty until the server lists the capture too
// (GET /api/collections/[id]/summary `pending`). The two lists are merged by capture id.
import { create } from "zustand";

import type { PendingEntry } from "@storelah/shared/domain/dto";

export type RoutedEntry = { captureId: string; collectionId: string; heard: string };

type Pending = {
  routed: RoutedEntry[];
  /** A capture routed into `collectionId`; adding the same capture again replaces it (it may move tables). */
  add: (entry: RoutedEntry) => void;
  /** The capture landed, failed or was discarded: its row goes. */
  settle: (captureId: string) => void;
  /** Sign-out wipes every user-scoped store. */
  clear: () => void;
};

export const usePendingStore = create<Pending>()((set) => ({
  routed: [],
  add: (entry) => set((s) => ({ routed: [entry, ...s.routed.filter((p) => p.captureId !== entry.captureId)] })),
  settle: (captureId) =>
    set((s) =>
      s.routed.some((p) => p.captureId === captureId)
        ? { routed: s.routed.filter((p) => p.captureId !== captureId) }
        : s,
    ),
  clear: () => set({ routed: [] }),
}));

/** Every capture this phone routed; select it whole (one stable array) and narrow with `mergePending`. */
export function useRoutedEntries(): RoutedEntry[] {
  return usePendingStore((s) => s.routed);
}

/**
 * The "Filling in…" rows of one table, newest first: this phone's routed captures, then the server's that are not
 * among them (web TableComponent's `ghosts`).
 */
export function mergePending(
  collectionId: string,
  routed: readonly RoutedEntry[],
  server: readonly PendingEntry[] | undefined,
): PendingEntry[] {
  const mine = routed
    .filter((p) => p.collectionId === collectionId)
    .map((p) => ({ captureId: p.captureId, transcript: p.heard }));
  const others = (server ?? []).filter((p) => !mine.some((m) => m.captureId === p.captureId));
  return [...mine, ...others];
}
