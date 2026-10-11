/**
 * The shared look of every ECharts chart (design-system.md, "Charts"): series colours, the light and on-colour
 * schemes, tooltips, the grid, axes, legend and bar tracks. ChartComponent and every newer chart component
 * (heatmaps, funnel, burn-down, stacked bars, gauges) build their options from these pieces, so they read as one set.
 *
 * Plain values and functions, no React and no directive: importable from server and client modules alike. The
 * chart itself is drawn by <EChart> (./EChart.tsx, client only).
 *
 * Charts are drawn on a canvas, which cannot read CSS tokens, so colours are literal here: the app palette's series
 * colours come in as `colors` (Renderer passes activeTheme(app)?.chart), the neutrals mirror src/app/tokens.css.
 */
import { DEFAULT_DATA_THEME } from "@/lib/themes";
import { shortNumber } from "@/lib/format";

/** Series colours of an uncoloured app: the blue data scale. */
export const DEFAULT_SERIES: string[] = [...DEFAULT_DATA_THEME.chart];

/** Series on a coloured view: white at falling strengths, so they read on any fill without a colour of their own. */
export const ON_COLOR_SERIES = ["rgba(255,255,255,0.95)", "rgba(255,255,255,0.72)", "rgba(255,255,255,0.52)", "rgba(255,255,255,0.36)", "rgba(255,255,255,0.24)", "rgba(255,255,255,0.14)"];

/** The ink of one scheme: axis labels, legend text, guide lines, the soft track behind bars, and an empty cell. */
export type ChartInk = { label: string; legend: string; guide: string; track: string; empty: string };

/**
 * The two colour schemes of a chart. Guides are faint dashed horizontals with a soft column track behind each bar:
 * enough to trace a value across, never a ruled grid. `empty` is a cell with no data (heatmaps), --color-surface.
 */
export const CHART_SCHEME: { light: ChartInk; onColor: ChartInk } = {
  light: { label: "#8b8b94", legend: "#52525b", guide: "rgba(10,10,10,0.08)", track: "rgba(10,10,10,0.035)", empty: "#f6f6f7" },
  onColor: { label: "rgba(255,255,255,0.72)", legend: "rgba(255,255,255,0.86)", guide: "rgba(255,255,255,0.18)", track: "rgba(255,255,255,0.08)", empty: "rgba(255,255,255,0.08)" },
};

/** The scheme for a chart on white (default) or on a coloured view's glass well (`onColor`). */
export const chartInk = (onColor?: boolean): ChartInk => (onColor ? CHART_SCHEME.onColor : CHART_SCHEME.light);

/** The series colours to use: on colour always ON_COLOR_SERIES; otherwise the app's, or the default blue. */
export const seriesColors = (colors?: string[], onColor?: boolean): string[] => (onColor ? ON_COLOR_SERIES : colors?.length ? colors : DEFAULT_SERIES);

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

/**
 * How much of the data colour each heat shade mixes into the empty cell, lightest first: four shades, five levels
 * with the empty one. The same steps as the month heatmap (CalendarComponent), so every heatmap reads alike.
 */
export const SHADE_MIX = [22, 45, 70, 100] as const;

/**
 * On colour (a colour card), the shades are white at these strengths, one per SHADE_MIX step: two soft ones that
 * carry white text and two bright ones that carry the fill's own colour, so a cell's text reads at every level.
 */
export const ON_COLOR_SHADE_ALPHA = [0.24, 0.36, 0.72, 1] as const;

/**
 * The heat shades as literal colours for a canvas (CSS does this with color-mix): `base` (a #rrggbb data colour)
 * mixed into the empty cell at each SHADE_MIX step. On colour, white at rising strengths.
 */
export function heatShades(base: string, onColor?: boolean): string[] {
  if (onColor) return ON_COLOR_SHADE_ALPHA.map((a) => `rgba(255,255,255,${a})`);
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  if (!/^#[0-9a-f]{6}$/i.test(base)) return SHADE_MIX.map(() => base);
  const [a, b] = [rgb(base), rgb(CHART_SCHEME.light.empty)];
  return SHADE_MIX.map((m) => `#${a.map((c, i) => Math.round((c * m + b[i] * (100 - m)) / 100).toString(16).padStart(2, "0")).join("")}`);
}
