// Home (app/(tabs)/apps/index.tsx): which app its pager shows, and whether Home is the screen in front. The capture dock
// reads `focused` to draw its states inside Home (the listening card, the capture rows in Today) instead of floating
// them over the page; `useScrollAnchors` keeps where each app was scrolled to, so its sheet and its page open there.
import { create } from "zustand";

type HomeState = {
  /** Home is the focused screen. */
  focused: boolean;
  /** The app the pager shows, by slug; null until the person picks one (the first app shows). */
  slug: string | null;
  /**
   * The pager is on its last page, the "+" page after the apps (a new app starts there). Only while there is an app;
   * selecting any app leaves it, so a new app set up from it is the page Home lands on.
   */
  plus: boolean;
  /**
   * The pager is on its first page, Home's apps page before the apps (what's due across them, and each app as a card).
   * Only while there is an app; Home opens on the first app, not here, and selecting any app or the "+" page leaves it.
   */
  appsPage: boolean;
  /**
   * Home is drawing the dock's capture rows in its Today card. Only then does the floating card stack step aside: with
   * no Today card (no apps, an app still loading or failed), captures keep their floating cards on Home too.
   */
  inline: boolean;
  setFocused: (focused: boolean) => void;
  select: (slug: string) => void;
  /** Onto the "+" page. */
  selectPlus: () => void;
  /** Onto the apps page. */
  selectAppsPage: () => void;
  setInline: (inline: boolean) => void;
  /** Sign-out: the next account starts on its own first app. */
  reset: () => void;
};

export const useHomeStore = create<HomeState>()((set) => ({
  focused: false,
  slug: null,
  plus: false,
  appsPage: false,
  inline: false,
  setFocused: (focused) => set((s) => (s.focused === focused ? s : { focused })),
  select: (slug) =>
    set((s) => (s.slug === slug && !s.plus && !s.appsPage ? s : { slug, plus: false, appsPage: false })),
  selectPlus: () => set((s) => (s.plus ? s : { plus: true, appsPage: false })),
  selectAppsPage: () => set((s) => (s.appsPage ? s : { appsPage: true, plus: false })),
  setInline: (inline) => set((s) => (s.inline === inline ? s : { inline })),
  reset: () => {
    useScrollAnchors.setState({ anchors: {} });
    set({ slug: null, plus: false, appsPage: false });
  },
}));

/** Home is in front (the dock draws its states inside it). */
export function useHomeFocused(): boolean {
  return useHomeStore((s) => s.focused);
}

/** Home is in front and its Today card draws the capture rows (the floating stack steps aside). */
export function useHomeRows(): boolean {
  return useHomeStore((s) => s.focused && s.inline);
}

/**
 * Where an app was last scrolled to, by the card at the top: the Overview card's id and how far into it (0..1). Home's
 * sheet writes it when its glance is scrolled, the app page when it is; each opens at it, so the app page opens on
 * what the sheet was showing and the sheet comes back to what the page was showing.
 */
export type ScrollAnchor = { id: string; frac: number };

type ScrollAnchors = {
  /** By app slug. */
  anchors: Record<string, ScrollAnchor | undefined>;
  setAnchor: (slug: string, anchor: ScrollAnchor | null) => void;
};

export const useScrollAnchors = create<ScrollAnchors>()((set) => ({
  anchors: {},
  setAnchor: (slug, anchor) =>
    set((s) => {
      const was = s.anchors[slug];
      if (was?.id === anchor?.id && Math.abs((was?.frac ?? 0) - (anchor?.frac ?? 0)) < 0.01) return s;
      return { anchors: { ...s.anchors, [slug]: anchor ?? undefined } };
    }),
}));

/** The anchor of `slug` right now, read once (an opening screen scrolls to it; it does not follow later writes). */
export function scrollAnchorOf(slug: string): ScrollAnchor | undefined {
  return useScrollAnchors.getState().anchors[slug];
}
