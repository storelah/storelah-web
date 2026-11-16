// Home (app/(tabs)/apps/index.tsx): which page its pager shows, and whether Home is the screen in front. The capture dock
// reads `focused` and `shown` to draw its states inside Home (the listening card in an app page's band, a saved
// capture's row in Today) instead of over the page; `useScrollAnchors` keeps where each app was scrolled to, so its
// sheet and its page open there.
import { create } from "zustand";

type HomeState = {
  /** Home is the focused screen. */
  focused: boolean;
  /** The app the pager shows, by slug, once off the apps page; null until the person picks one (the first app shows). */
  slug: string | null;
  /**
   * The pager is on its first page, Home's apps page before the apps (Up next, each app as a card, and Add), where Home
   * opens (`poc.html` v70). Only while there is an app; selecting any app leaves it, so a new app set up from the
   * Templates page is the page Home lands on.
   */
  appsPage: boolean;
  /**
   * Home is drawing its Today card's list: a saved capture of the app shown is set down in it as its saved row. With
   * no list (no apps, an app still loading or failed) the capture card flies into its app instead.
   */
  inline: boolean;
  /**
   * The app whose page Home's pager shows, by slug; null on the apps page or with no apps. A recording
   * started on it listens in its band (Listening.tsx); a saved capture of it is set down in its list (JobCardStack).
   */
  shown: string | null;
  setFocused: (focused: boolean) => void;
  select: (slug: string) => void;
  /** Onto the apps page. */
  selectAppsPage: () => void;
  setInline: (inline: boolean) => void;
  setShown: (slug: string | null) => void;
  /** Sign-out: the next account starts on its own apps page. */
  reset: () => void;
};

export const useHomeStore = create<HomeState>()((set) => ({
  focused: false,
  slug: null,
  appsPage: true,
  inline: false,
  shown: null,
  setFocused: (focused) => set((s) => (s.focused === focused ? s : { focused })),
  select: (slug) => set((s) => (s.slug === slug && !s.appsPage ? s : { slug, appsPage: false })),
  selectAppsPage: () => set((s) => (s.appsPage ? s : { appsPage: true })),
  setInline: (inline) => set((s) => (s.inline === inline ? s : { inline })),
  setShown: (shown) => set((s) => (s.shown === shown ? s : { shown })),
  reset: () => {
    useScrollAnchors.setState({ anchors: {} });
    set({ slug: null, appsPage: true });
  },
}));

/** Home is in front and its Today card draws its list (a saved capture of the app shown is set down in it). */
export function useHomeRows(): boolean {
  return useHomeStore((s) => s.focused && s.inline);
}

/**
 * Home is in front on an app's page: a recording started here listens in the page's band rather than behind the veil
 * (the apps page has no band of its own, so it veils as every other page does).
 */
export function useHomeBand(): boolean {
  return useHomeStore((s) => s.focused && s.shown != null);
}

/** Home is in front on the page of `slug` with its list drawn: a saved capture of that app is set down in the list. */
export function homeListsApp(slug: string | null): boolean {
  const s = useHomeStore.getState();
  return !!slug && s.focused && s.inline && s.shown === slug;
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
