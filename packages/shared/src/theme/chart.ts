/**
 * The colours of every chart (design-system.md, "Charts"): series colours, the light and on-colour schemes, and the
 * heat shades of a canvas heatmap. Charts are drawn on a canvas (ECharts on the web), which cannot read CSS tokens, so
 * colours are literal here: an app palette's series colours come in as `colors`, the neutrals mirror the web's
 * src/app/tokens.css. The option builders (axes, tooltips, sizes) are each platform's own (web: echarts-base.ts).
 */
import { ON_COLOR_SHADE_ALPHA, SHADE_MIX } from "../render/color-card";
import { DEFAULT_DATA_THEME } from "./palettes";

/** Series colours of an uncoloured app: the blue data scale. */
export const DEFAULT_SERIES: string[] = [...DEFAULT_DATA_THEME.chart];

/** Series on a coloured view: white at falling strengths, so they read on any fill without a colour of their own. */
export const ON_COLOR_SERIES = ["rgba(255,255,255,0.95)", "rgba(255,255,255,0.72)", "rgba(255,255,255,0.52)", "rgba(255,255,255,0.36)", "rgba(255,255,255,0.24)", "rgba(255,255,255,0.14)"];

/**
 * The ink of one scheme: axis labels, legend text, guide lines, the soft track behind bars, an empty cell, and a
 * reference line (a target, limit or even pace drawn across the data).
 */
export type ChartInk = { label: string; legend: string; guide: string; track: string; empty: string; reference: string };

/**
 * The two colour schemes of a chart. Guides are faint dashed horizontals with a soft column track behind each bar:
 * enough to trace a value across, never a ruled grid. `empty` is a cell with no data (heatmaps), --color-surface.
 */
export const CHART_SCHEME: { light: ChartInk; onColor: ChartInk } = {
  light: { label: "#8b8b94", legend: "#52525b", guide: "rgba(10,10,10,0.08)", track: "rgba(10,10,10,0.035)", empty: "#f6f6f7", reference: "#b8bcc6" },
  onColor: { label: "rgba(255,255,255,0.72)", legend: "rgba(255,255,255,0.86)", guide: "rgba(255,255,255,0.18)", track: "rgba(255,255,255,0.08)", empty: "rgba(255,255,255,0.08)", reference: "rgba(255,255,255,0.45)" },
};

/**
 * A reference line (a budget's even pace, a goal or limit across a chart): a light neutral, thinner than the data
 * line's 2-2.5 px and dashed, so it stays visible but recedes behind the data. Its colour is the scheme's `reference`
 * (on a dark ground REFERENCE_ON_DARK); `dash` is the default dash when the line does not set its own.
 */
export const REFERENCE_LINE = { width: 1.25, dash: [5, 5] as [number, number] };
/** The reference line's colour on a dark ground (the muted line at about 40% on black). */
export const REFERENCE_ON_DARK = "rgba(255,255,255,0.32)";

/** The scheme for a chart on white (default) or on a coloured view's glass well (`onColor`). */
export const chartInk = (onColor?: boolean): ChartInk => (onColor ? CHART_SCHEME.onColor : CHART_SCHEME.light);

/** The series colours to use: on colour always ON_COLOR_SERIES; otherwise the app's, or the default blue. */
export const seriesColors = (colors?: string[], onColor?: boolean): string[] => (onColor ? ON_COLOR_SERIES : colors?.length ? colors : DEFAULT_SERIES);

// The heat shade steps live with the colour card (it re-declares them for its own fill).
export { ON_COLOR_SHADE_ALPHA, SHADE_MIX };

/**
 * The heat shades as literal colours for a canvas (CSS does this with color-mix): `base` (a #rrggbb data colour)
 * mixed into the empty cell at each SHADE_MIX step. On colour, white at rising strengths.
 */
export function heatShades(base: string, onColor?: boolean): string[] {
  if (onColor) return ON_COLOR_SHADE_ALPHA.map((a) => `rgba(255,255,255,${a})`);
  return SHADE_MIX.map((m) => mixHex(base, CHART_SCHEME.light.empty, m / 100));
}

/**
 * A #rrggbb colour mixed into another #rrggbb, keeping `keep` (0..1) of the first: CSS `color-mix(in srgb, …)` as a
 * literal, for a canvas or a native view that cannot run CSS. Any other notation returns the first colour as it is.
 */
export function mixHex(color: string, into: string, keep: number): string {
  const hex = /^#[0-9a-f]{6}$/i;
  if (!hex.test(color) || !hex.test(into)) return color;
  const ch = (s: string, i: number) => parseInt(s.slice(i, i + 2), 16);
  const mix = (i: number) => Math.round(ch(color, i) * keep + ch(into, i) * (1 - keep)).toString(16).padStart(2, "0");
  return `#${mix(1)}${mix(3)}${mix(5)}`;
}
