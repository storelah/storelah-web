// A chart's ink in the app's scheme (Settings › Appearance). The shared CHART_SCHEME has the light page's and a colour
// card's; the dark page's mirrors the light one token for token from the board's dark `:root` (board v103): labels in
// `--ink-3i`, the legend and the scrub line in `--ink-2`, guides and bar tracks the page's ink at the light scheme's
// strengths, an empty cell `--surface`, and the reference line the shared dark-ground reference (REFERENCE_ON_DARK).
import { CHART_SCHEME, REFERENCE_ON_DARK, type ChartInk } from "@storelah/shared/theme/chart";

import { PAGE_DARK_INK, useTheme } from "@/ui/tokens";

/** The chart ink on the dark page (#121214). */
export const CHART_DARK: ChartInk = {
  label: PAGE_DARK_INK.ink3,
  legend: PAGE_DARK_INK.ink2,
  guide: "rgba(244, 244, 245, 0.08)",
  track: "rgba(244, 244, 245, 0.035)",
  empty: PAGE_DARK_INK.surface,
  reference: REFERENCE_ON_DARK,
};

/** The chart ink for a plot on a colour card (`onColor`), or on the page in the app's scheme. */
export function useChartInk(onColor?: boolean): ChartInk {
  const { dark } = useTheme();
  if (onColor) return CHART_SCHEME.onColor;
  return dark ? CHART_DARK : CHART_SCHEME.light;
}
