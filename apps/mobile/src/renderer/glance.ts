// The glance look of a component card: how Home's top sheet draws an app's Overview cards (features/home/TopSheet.tsx `Glance`).
// The same views and the same data as the app page, drawn flatter and shorter: a grey tile with no edge or shadow, and
// one layout for every card (renderer/GlanceParts.tsx): the title with the card's status in its top-right corner (a
// trend against the period before, or a status badge), the big figure under it, and only the lines a glance needs (a
// few upcoming rows, a budget's one line and its small chart). A view reads `useGlance()`; outside Home it is false
// and nothing changes.
import { createContext, useContext } from "react";

export const GlanceContext = createContext(false);

/** The card is drawn as a glance on Home's top sheet. */
export function useGlance(): boolean {
  return useContext(GlanceContext);
}

/** Opens the app Home's sheet is showing, as its "Open ›" does; null outside Home. A glance's chip opens it so. */
export const GlanceOpenContext = createContext<(() => void) | null>(null);

export function useGlanceOpen(): (() => void) | null {
  return useContext(GlanceOpenContext);
}

/**
 * Upcoming rows a glance shows (the app page shows them all): two, so the card stays whole inside the fixed sheet
 * beside the figure card above it.
 */
export const GLANCE_ROWS = 2;
