// Which app the capture dock files into (web DockSlot.tsx): the open app page's id while it is focused, null
// anywhere else (the decision model picks the app). An app page claims the target on focus and hands it back on blur;
// a hand-back only clears its own claim, so going from one app straight to another never ends with no app.
import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { create } from "zustand";

type DockTarget = {
  /** The open app's id, or null for "no app in particular". */
  appId: string | null;
  claim: (appId: string) => void;
  release: (appId: string) => void;
};

export const useDockTargetStore = create<DockTarget>()((set, get) => ({
  appId: null,
  claim: (appId) => set({ appId }),
  release: (appId) => {
    if (get().appId === appId) set({ appId: null });
  },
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
