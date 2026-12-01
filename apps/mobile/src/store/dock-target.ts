// Which app the capture dock files into (web DockSlot.tsx): the open app page's id while it is focused, null
// anywhere else (the decision model picks the app). And, for one recording, the entry it changes (a preview's mic). An app page claims the target on focus and hands it back on blur;
// a hand-back only clears its own claim, so going from one app straight to another never ends with no app.
import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { create } from "zustand";

type DockTarget = {
  /** The open app's id, or null for "no app in particular". */
  appId: string | null;
  /**
   * The entry the next recording changes (a preview's "Change by voice", round 76), or null: set by the preview's mic
   * just before it starts the dock's recording, read once as the recording starts, and cleared as it ends.
   */
  change: string | null;
  /** The entry the recording under way changes (what `change` was as it started); null when it changes none. */
  changing: string | null;
  claim: (appId: string) => void;
  release: (appId: string) => void;
  aim: (recordId: string | null) => void;
};

export const useDockTargetStore = create<DockTarget>()((set, get) => ({
  appId: null,
  change: null,
  changing: null,
  claim: (appId) => set({ appId }),
  release: (appId) => {
    if (get().appId === appId) set({ appId: null });
  },
  aim: (change) => set({ change }),
}));

/** The app the dock files into right now (for the dock and its uploads). */
export function useDockTargetAppId(): string | null {
  return useDockTargetStore((s) => s.appId);
}

/** Makes `appId` the dock's target while the calling screen is focused. Undefined (still loading) claims nothing. */
export function useDockTarget(appId: string | undefined): void {
  const claim = useDockTargetStore((s) => s.claim);
  const release = useDockTargetStore((s) => s.release);
  useFocusEffect(
    useCallback(() => {
      if (!appId) return;
      claim(appId);
      return () => release(appId);
    }, [appId, claim, release]),
  );
}
