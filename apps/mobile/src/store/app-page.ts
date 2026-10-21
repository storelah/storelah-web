// The app page in front, for the dock's Data button (features/shell/FloatingTabBar.tsx DockSideButton): which app, whether
// its Data view is showing, and how to switch it. An app page claims it on focus and hands it back on blur (a hand-back
// clears only its own claim), so the button shows only while an app page is open: never on Home or Notifications.
import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { create } from "zustand";

export type AppPageFront = {
  slug: string;
  /** Its Data view is showing. */
  data: boolean;
  /** Data on, or back to the Overview. */
  toggleData: () => void;
};

type AppPageStore = {
  front: AppPageFront | null;
  claim: (front: AppPageFront) => void;
  release: (slug: string) => void;
};

export const useAppPageStore = create<AppPageStore>()((set, get) => ({
  front: null,
  claim: (front) => set({ front }),
  release: (slug) => {
    if (get().front?.slug === slug) set({ front: null });
  },
}));

/** The app page in front, or null anywhere else. */
export function useAppPageFront(): AppPageFront | null {
  return useAppPageStore((s) => s.front);
}

/** Makes this app page the one in front while it is focused. An empty slug (still loading) claims nothing. */
export function useAppPageClaim(slug: string, data: boolean, toggleData: () => void): void {
  const claim = useAppPageStore((s) => s.claim);
  const release = useAppPageStore((s) => s.release);
  useFocusEffect(
    useCallback(() => {
      if (!slug) return;
      claim({ slug, data, toggleData });
      return () => release(slug);
    }, [slug, data, toggleData, claim, release]),
  );
}
