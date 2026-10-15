/**
 * The shared look of every ECharts chart (design-system.md, "Charts"): series colours, the light and on-colour
 * schemes, tooltips, the grid, axes, legend and bar tracks. ChartComponent and every newer chart component
 * (heatmaps, funnel, burn-down, stacked bars, gauges) build their options from these pieces, so they read as one set.
 *
 * Plain values and functions, no React and no directive: importable from server and client modules alike. The
 * chart itself is drawn by <EChart> (./EChart.tsx, client only).
 *
 * The colours (series, the two schemes, heat shades) are @storelah/shared/theme/chart's, re-exported here: the app
 * palette's series colours come in as `colors` (Renderer passes activeTheme(app)?.chart).
 */
import { shortNumber } from "@/lib/format";
import type { ChartInk } from "@storelah/shared/theme/chart";

// The colours (series, schemes, heat shades) are shared with the Expo app.
export * from "@storelah/shared/theme/chart";

/** Chart heights: inside a card, and bare inside another card (a block view). */
export const CHART_HEIGHT = { card: 240, bare: 220 } as const;

/** A tooltip's value: the exact figure. */
export const fullValue = (v: unknown) => (typeof v === "number" ? shortNumber(v).full : String(v ?? ""));
/** An axis value: shortened (1.2K, 3M); the tooltip shows the exact one. */
export const shortAxisValue = (v: number) => shortNumber(v).short;

/** What every option starts with: the series colours and the short entry animation. */
export const baseOption = (colors: string[]) => ({ color: colors, animationDuration: 300 });

/** Tooltip for charts along an axis (bar, line), and for charts of items (pie, funnel, heatmap cells). */
export const axisTooltip = { trigger: "axis", valueFormatter: fullValue } as const;
export const itemTooltip = { trigger: "item", valueFormatter: fullValue } as const;

/** Room around the plot of an axis chart: the value labels on the left, category labels below. */
export const CHART_GRID = { left: 40, right: 12, top: 12, bottom: 36 } as const;

/** The value axis: four dashed guides, no line or ticks, shortened labels. */
export const valueAxis = (ink: ChartInk) => ({
  type: "value",
  splitNumber: 4,
  splitLine: { show: true, lineStyle: { color: ink.guide, type: [4, 4], width: 1 } },
  axisLine: { show: false },
  axisTick: { show: false },
  axisLabel: { color: ink.label, formatter: shortAxisValue },
});

/** Up to this many categories, every one is labelled; more (a month of days), ECharts labels every few that fit. */
export const LABEL_EVERY_UP_TO = 8;

/**
 * The category axis: no line or ticks, long labels cut short. A few categories are each labelled (ECharts otherwise
 * skips some when narrow); many (daily buckets) get a label every few, as many as fit the width, and any that would
 * still touch are hidden (hideOverlap), so they never overprint. `rotate` tilts crowded labels; `formatter` shortens
 * what is shown (e.g. a day's short name).
 */
export const categoryAxis = (ink: ChartInk, data: string[], opts: { rotate?: number; formatter?: (v: string) => string } = {}) => ({
  type: "category",
  data,
  axisLine: { show: false },
  axisTick: { show: false },
  axisLabel: {
    color: ink.label,
    interval: data.length <= LABEL_EVERY_UP_TO ? 0 : ("auto" as const),
    hideOverlap: true,
    rotate: opts.rotate ?? 0,
    width: 72,
    overflow: "truncate",
    ...(opts.formatter ? { formatter: opts.formatter } : {}),
  },
});

/** A legend under the chart, small round markers. Used instead of labels around a ring, which a narrow card cuts off. */
export const legendBottom = (ink: ChartInk) => ({ bottom: 0, icon: "circle", itemWidth: 8, itemHeight: 8, itemGap: 12, textStyle: { color: ink.legend, fontSize: 12 } });

/** Rounded bar tops (a stacked bar rounds only its top segment). */
export const BAR_RADIUS: [number, number, number, number] = [8, 8, 0, 0];
export const BAR_MAX_WIDTH = 28;
/** A soft full-height track behind each bar, so its height reads against the whole scale. */
export const barTrack = (ink: ChartInk) => ({ showBackground: true, backgroundStyle: { color: ink.track, borderRadius: BAR_RADIUS } });
/** A faint fill under a line, in the series colour. */
export const lineArea = (onColor?: boolean) => ({ areaStyle: { opacity: onColor ? 0.12 : 0.08 }, symbolSize: 6 });
