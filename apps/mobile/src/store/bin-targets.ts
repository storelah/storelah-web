// Where a filed capture card flies to (web `data-bin-target`): each view that stands for an app on screen (its card on
// Apps, its icon on the app page) registers its box in window coordinates under the app's slug while its screen is
// focused (features/capture/BinTarget.tsx). The box is measured with measureInWindow on layout, at scroll end and when a
// card is filed; nothing subscribes to this store (it is read with getState), so a scroll never re-renders a view.
// The latest registration wins, and a hand-back only clears its own, as with the dock's target (dock-target.ts).
// Home's posters register as `poster` (board v92: a capture's chip is tossed into the poster, aimed at its figure,
// `aim`), the app page's header as an icon.
import type { SharedValue } from "react-native-reanimated";
import { create } from "zustand";

import type { WindowRect } from "@/ui/Menu";

export type BinTarget = {
  /** Which registration this is: a stale measurement or hand-back from one since replaced is ignored. */
  id: number;
  /** The view's box in window coordinates, null until it is first measured. */
  rect: WindowRect | null;
  /** What it is: Home's poster takes a tossed chip; any other view a flying card. */
  kind?: "poster";
  /** The part of it a chip is aimed at (the poster's figure), in window coordinates; null for its centre. */
  aim?: WindowRect | null;
  /** The view's scale, pulsed when a card lands in it. */
  pulse: SharedValue<number>;
  /** Measures the view again (measureInWindow), updating `rect` when the answer comes. */
  measure: () => void;
};

type BinTargets = {
  targets: Readonly<Record<string, BinTarget>>;
  register: (slug: string, target: BinTarget) => void;
  unregister: (slug: string, id: number) => void;
  setRect: (slug: string, id: number, rect: WindowRect, aim?: WindowRect | null) => void;
};

export const useBinTargets = create<BinTargets>()((set, get) => ({
  targets: {},
  register: (slug, target) => set({ targets: { ...get().targets, [slug]: target } }),
  unregister: (slug, id) => {
    const { [slug]: mine, ...rest } = get().targets;
    if (mine?.id === id) set({ targets: rest });
  },
  setRect: (slug, id, rect, aim) => {
    const { targets } = get();
    const mine = targets[slug];
    if (mine?.id === id)
      set({ targets: { ...targets, [slug]: { ...mine, rect, ...(aim === undefined ? {} : { aim }) } } });
  },
}));

let lastId = 0;
/** A fresh registration id. */
export const nextBinTargetId = () => ++lastId;

/** The app's view on screen now, or null when no focused screen shows it. */
export function binTarget(slug: string | null | undefined): BinTarget | null {
  return slug ? (useBinTargets.getState().targets[slug] ?? null) : null;
}

/** Measures one app's view again (a card for it was just filed). */
export function remeasureBinTarget(slug: string): void {
  binTarget(slug)?.measure();
}

/** Measures every registered view again: a scroll view calls it when its scroll comes to rest. */
export function remeasureBinTargets(): void {
  for (const target of Object.values(useBinTargets.getState().targets)) target.measure();
}
