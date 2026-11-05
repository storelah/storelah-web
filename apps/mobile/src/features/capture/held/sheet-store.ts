// Which held sheets have opened by themselves, and which cards still have one to come (auto-open.ts opens them). Apart
// from the hook, so a capture card can ask without pulling in the session and the router.
import { create } from "zustand";

import { repeatsHold, unreadHold } from "@storelah/shared/capture/held-reason";
import type { CaptureCard } from "@storelah/shared/capture/queue-core";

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

/** Held for its app, or held in its table with nothing of it read (unreadHold) or to ask if it counts twice (repeatsHold). */
const opensItself = (c: CaptureCard) =>
  !!c.held || (c.needs === "details" && !!c.result && (unreadHold(c.result.capture) || repeatsHold(c.result.capture)));

/** Its sheet is still to open by itself (opensItself): here and now, not offered yet. */
export const sheetToCome = (c: CaptureCard, offered: readonly string[]): boolean =>
  opensItself(c) && !!c.captureId && !!c.result && !offered.includes(c.key) && !c.late;
