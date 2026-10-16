// Home (app/(tabs)/apps/index.tsx): which app its pager shows, and whether Home is the screen in front. The capture dock
// reads `focused` to draw its states inside Home (the listening card, the capture rows in Today) instead of floating
// them over the page, and the tab bar reads it to take Home's dark ground.
import { create } from "zustand";

type HomeState = {
  /** Home is the focused screen. */
  focused: boolean;
  /** The app the pager shows, by slug; null until the person picks one (the first app shows). */
  slug: string | null;
  /**
   * Home is drawing the dock's capture rows in its Today card. Only then does the floating card stack step aside: with
   * no Today card (no apps, an app still loading or failed), captures keep their floating cards on Home too.
   */
  inline: boolean;
  setFocused: (focused: boolean) => void;
  select: (slug: string) => void;
  setInline: (inline: boolean) => void;
  /** Sign-out: the next account starts on its own first app. */
  reset: () => void;
};

export const useHomeStore = create<HomeState>()((set) => ({
  focused: false,
  slug: null,
  inline: false,
  setFocused: (focused) => set((s) => (s.focused === focused ? s : { focused })),
  select: (slug) => set((s) => (s.slug === slug ? s : { slug })),
  setInline: (inline) => set((s) => (s.inline === inline ? s : { inline })),
  reset: () => set({ slug: null }),
}));

/** Home is in front (the dock draws its states inside it). */
export function useHomeFocused(): boolean {
  return useHomeStore((s) => s.focused);
}

/** Home is in front and its Today card draws the capture rows (the floating stack steps aside). */
export function useHomeRows(): boolean {
  return useHomeStore((s) => s.focused && s.inline);
}
