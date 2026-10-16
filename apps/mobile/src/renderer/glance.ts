// The glance look of a component card: how Home's top sheet draws an app's Overview cards (features/home/TopSheet.tsx `Glance`).
// The same views and the same data as the app page, drawn flatter and shorter: a grey tile with no edge or shadow,
// tighter padding, and only the lines a glance needs (a few upcoming rows, a summary without its period line). A view
// reads `useGlance()`; outside Home it is false and nothing changes.
import { createContext, useContext } from "react";

export const GlanceContext = createContext(false);

/** The card is drawn as a glance on Home's top sheet. */
export function useGlance(): boolean {
  return useContext(GlanceContext);
}

/** Upcoming rows a glance shows (the app page shows them all). */
export const GLANCE_ROWS = 3;
