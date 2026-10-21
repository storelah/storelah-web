// The glance look of a component card: how Home's top sheet draws an app's Overview cards (features/home/TopSheet.tsx `Glance`).
// The same views and the same data as the app page, drawn flatter and shorter: a grey tile with no edge or shadow, and
// one layout for every card (renderer/GlanceParts.tsx): the title with the card's status in its top-right corner (a
// trend against the period before, or a status badge), the big figure under it, and only the lines a glance needs (a
// few upcoming rows, a budget's one line and its small chart). A view reads `useGlance()`; outside Home it is false
// and nothing changes.
import { createContext, useContext } from "react";

import { compareChip } from "@storelah/shared/render/summary";

export const GlanceContext = createContext(false);

/** The card is drawn as a glance on Home's top sheet. */
export function useGlance(): boolean {
  return useContext(GlanceContext);
}

/**
 * Upcoming rows a glance shows (the app page shows them all): two, so the card stays whole inside the fixed sheet
 * beside the figure card above it.
 */
export const GLANCE_ROWS = 2;

/** A glance figure's change against the period before: which way it went and by how much ("12%"). */
export type GlanceTrend = { up: boolean; pct: string };

/**
 * The trend a glance card shows in its corner: the change from `previous` to `value` as a percentage of `previous`,
 * worded as the app page's comparison chip words it (compareChip: whole percent from 10 % up, one decimal under it,
 * ">999%" past that), without its arrow. None when there is nothing to compare with (no previous figure, or a previous
 * of 0, where no percentage exists) or nothing changed. The direction is the figure's own, not a verdict: up is up.
 */
export function glanceTrend(value: number, previous: number | null | undefined): GlanceTrend | null {
  if (previous == null || previous === 0 || !Number.isFinite(previous) || value === previous) return null;
  return { up: value > previous, pct: compareChip(value, previous).text.replace(/^[▲▼]\s*/, "") };
}
