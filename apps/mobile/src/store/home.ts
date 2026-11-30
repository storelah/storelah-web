// Home (app/(tabs)/apps/index.tsx): whether it is on the Shelf or on one app's Home page (round 46: there is no pager
// between apps), and whether Home is the screen in front. The capture dock
// reads `focused` and `shown` to draw its states inside Home (the listening card in an app page's band, a saved
// capture's row in Today) instead of over the page; `useScrollAnchors` keeps where each app was scrolled to, so its
// sheet and its page open there.
import { create } from "zustand";

type HomeState = {
  /** Home is the focused screen. */
  focused: boolean;
  /** The app whose Home page shows, by slug, once off the Shelf (`select`); null until one is picked. */
  slug: string | null;
  /**
   * Home is on the Shelf, its first page and where it opens (`poc.html` v88: the wordmark row, the reminders line, a
   * poster per app, Recently added). Nothing in the app leaves it for an app's Home page now (`select` is called only
   * by tests): a poster pushes the app's page, a template set up or used lands on the Shelf (Start) or on the new app's
   * page over it (Use this template), each setting this back first, and a capture decided for an app stays on the
   * Shelf and glides to its poster (`landOn`, board round 69). The Home page's back button, the dock's Home and
   * Android's back come back to it.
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
  /**
   * A capture decided for an app (board v92, round 69: it lands on Home, never in the app's page): the Shelf comes to
   * its top, its search folds, and the shelf glides to the app's poster. `seq` goes up with each, so the same app twice
   * glides twice.
   */
  glide: { slug: string; seq: number; at: number } | null;
  setFocused: (focused: boolean) => void;
  /** Leaves the Shelf for `slug`'s Home page. Nothing in the app calls it since v92 (a capture lands, `landOn`). */
  select: (slug: string) => void;
  /** Back to the Shelf. */
  selectAppsPage: () => void;
  /** Back to the Shelf, to glide to `slug`'s poster (`glide`). */
  landOn: (slug: string) => void;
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
  glide: null,
  setFocused: (focused) => set((s) => (s.focused === focused ? s : { focused })),
  select: (slug) => set((s) => (s.slug === slug && !s.appsPage ? s : { slug, appsPage: false })),
  selectAppsPage: () => set((s) => (s.appsPage ? s : { appsPage: true })),
  landOn: (slug) => set((s) => ({ appsPage: true, glide: { slug, seq: (s.glide?.seq ?? 0) + 1, at: Date.now() } })),
  setInline: (inline) => set((s) => (s.inline === inline ? s : { inline })),
  setShown: (shown) => set((s) => (s.shown === shown ? s : { shown })),
  reset: () => {
    useScrollAnchors.setState({ anchors: {} });
    set({ slug: null, appsPage: true, glide: null });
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
