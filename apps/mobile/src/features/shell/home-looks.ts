// Which app's look Home's receipt is in, shared by Home and the floating bar (`poc.html` paintDock): one share per look
// of APP_LOOKS, 0..1, adding to 1. Home writes it on the UI thread from its pager's place, so as it moves from Expenses to
// To-do the fade behind the dock goes from Expenses' cyan to To-do's orange with the finger, as each app's paper slides
// in under it. The signed-in shell (app/(tabs)/_layout.tsx) holds the value; it starts in the blue look, as Home's paper
// is with no app on show.
import { createContext, useContext } from "react";
import { interpolate, useSharedValue, type SharedValue } from "react-native-reanimated";

import { APP_LOOKS, BLUE_LOOK, type AppLook } from "@/ui/tokens";

export const HomeLooksContext = createContext<SharedValue<number[]> | null>(null);

/** All in one look: what an app's own page shows behind the dock, whatever Home last showed. */
export const onlyLook = (look: AppLook): number[] => APP_LOOKS.map((l) => (l === look ? 1 : 0));

/**
 * All in the blue look: Home with no app on show (none yet, or its list still loading), whose paper is then the blue
 * (lookOf with no app). Expenses' look comes first in APP_LOOKS but is cyan, so the first look is no stand-in for it.
 */
export const BLUE_SHARES: number[] = onlyLook(BLUE_LOOK);
const BLUE_AT = APP_LOOKS.indexOf(BLUE_LOOK);

/** The shell's value; outside the shell (Home drawn on its own), a value of the caller's own. */
export function useHomeLooks(): SharedValue<number[]> {
  const own = useSharedValue(BLUE_SHARES);
  return useContext(HomeLooksContext) ?? own;
}

/** Each look's index in APP_LOOKS, page by page: a look not among them is drawn blue. */
export const lookIndexes = (looks: readonly AppLook[]): number[] =>
  looks.map((l) => {
    const at = APP_LOOKS.indexOf(l);
    return at < 0 ? BLUE_AT : at;
  });

/** The share of each look at `position` (in pages) over pages in looks `pages` (indexes into APP_LOOKS). */
export function sharesAt(position: number, pages: readonly number[]): number[] {
  "worklet";
  if (pages.length === 0) return BLUE_SHARES;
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
