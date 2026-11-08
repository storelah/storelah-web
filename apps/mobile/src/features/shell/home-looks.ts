// Which app's look Home's receipt is in, shared by Home and the floating bar (`poc.html` paintDock): one share per look
// of APP_LOOKS, 0..1, adding to 1. Home writes it on the UI thread from its pager's place, so as it moves from Expenses to
// To-do the fade behind the dock goes from Expenses' blue to To-do's orange with the finger, as each app's paper slides
// in under it. The signed-in shell (app/(tabs)/_layout.tsx) holds the value; it starts in the first look, Expenses'.
import { createContext, useContext } from "react";
import { interpolate, useSharedValue, type SharedValue } from "react-native-reanimated";

import { APP_LOOKS, type AppLook } from "@/ui/tokens";

export const HomeLooksContext = createContext<SharedValue<number[]> | null>(null);

/** All in the first look. */
export const FIRST_LOOK: number[] = APP_LOOKS.map((_, k) => (k === 0 ? 1 : 0));

/** The shell's value; outside the shell (Home drawn on its own), a value of the caller's own. */
export function useHomeLooks(): SharedValue<number[]> {
  const own = useSharedValue(FIRST_LOOK);
  return useContext(HomeLooksContext) ?? own;
}

/** All in one look: what an app's own page shows behind the dock, whatever Home last showed. */
export const onlyLook = (look: AppLook): number[] => APP_LOOKS.map((l) => (l === look ? 1 : 0));

/** Each look's index in APP_LOOKS, page by page. */
export const lookIndexes = (looks: readonly AppLook[]): number[] => looks.map((l) => Math.max(0, APP_LOOKS.indexOf(l)));

/** The share of each look at `position` (in pages) over pages in looks `pages` (indexes into APP_LOOKS). */
export function sharesAt(position: number, pages: readonly number[]): number[] {
  "worklet";
  if (pages.length === 0) return FIRST_LOOK;
  const at = pages.map((_, i) => i);
  return APP_LOOKS.map((_, k) =>
    pages.length === 1
      ? pages[0] === k
        ? 1
        : 0
      : interpolate(
          position,
          at,
          pages.map((p) => (p === k ? 1 : 0)),
          "clamp",
        ),
  );
}
