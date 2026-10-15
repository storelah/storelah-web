// The pure half of the native charts (web ChartComponent / FunnelComponent / BurndownComponent build ECharts options
// from the same data): which series are drawn in which colour, which axis labels show, what a press reads out, and the
// text summary VoiceOver reads in place of the canvas (04-DESIGN-SYSTEM.md: "Charts get a text summary").
import { dayLabels } from "@storelah/shared/format";
import type { GroupedSeries, SeriesPoint } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";
import type { burndownPace } from "@storelah/shared/render/burndown";

/** A point's figure (destructured: `.value` reads as a shared value to the lint). */
const figure = ({ value }: SeriesPoint) => value;

/** An amount drawn short and read in full (shortNumber / shortValue). */
export type Fmt = (n: number) => { short: string; full: string };

/** The plot's height inside its card (web CHART_HEIGHT.card less the ECharts grid it does not need). */
export const CHART_HEIGHT = 220;
/** Bars never grow wider than this, however few buckets (web BAR_MAX_WIDTH). */
export const BAR_MAX_WIDTH = 28;
/** The rounded top of a bar (web BAR_RADIUS). */
export const BAR_RADIUS = 8;
/** Room per funnel stage: a funnel of many stages grows taller instead of squashing its labels (web STAGE_HEIGHT). */
export const STAGE_HEIGHT = 44;
/** At most this many labels along x: a month of days cannot all be named on a phone. */
export const MAX_X_LABELS = 6;

/** The y keys a plot row carries: one per series (a grouped chart has at most six plus Other). */
export const Y_KEYS = ["s0", "s1", "s2", "s3", "s4", "s5", "s6", "s7"] as const;
export type YKey = (typeof Y_KEYS)[number];
/** One bucket along x: its index, and each series' value there (null where a line has no point yet). */
export type PlotRow = { i: number } & { [K in YKey]?: number | null };

/** The axis names of each bucket: dates read as days (the short one on the axis, the full one in a readout). */
export function axisLabels(raw: string[]): { full: string[]; short: string[] } {
  const days = dayLabels(raw);
  return days ? { full: days.map((d) => d.full), short: days.map((d) => d.short) } : { full: raw, short: raw };
}

/** The bucket indices that get an x label: every one up to MAX_X_LABELS, else evenly spaced from the first. */
export function tickIndices(n: number, max = MAX_X_LABELS): number[] {
  if (n <= 0) return [];
  const step = n <= max ? 1 : Math.ceil(n / max);
  return Array.from({ length: Math.ceil(n / step) }, (_, k) => k * step);
}

/** The card's hint, word for word the web's: what is aggregated, by what, and split by what. */
export function chartHint(config: ConfigOf<"chart">, split: boolean): string {
  const { x, y } = config;
  return `${y.aggregate}${y.field ? ` of ${y.field}` : ""} by ${x.field}${x.bucket !== "value" ? ` (${x.bucket})` : ""}${split ? ` and ${config.series}` : ""}`;
}

export type PlotSeries = { key: YKey; label: string; values: number[]; color: string };

export type ChartModel = {
  kind: "bar" | "line" | "pie";
  /** Bars of several series: one column split into them (stacked) or side by side (grouped). */
  layout: "single" | "stacked" | "grouped" | "lines";
  full: string[];
  short: string[];
  series: PlotSeries[];
  rows: PlotRow[];
  empty: boolean;
};

/**
 * What a chart draws: one series, or (with `config.series`, bar or line) the grouped series in their order, each in
 * the next of `colors` (seriesColors). A pie always draws the single series, a slice per bucket.
 */
export function chartModel(
  config: ConfigOf<"chart">,
  data: { series: SeriesPoint[]; grouped?: GroupedSeries },
  colors: string[],
): ChartModel {
  const split = data.grouped && config.kind !== "pie" ? data.grouped : undefined;
  const raw = split ? split.labels : data.series.map((s) => s.label);
  const { full, short } = axisLabels(raw);
  const color = (k: number) => colors[k % colors.length];
  const series: PlotSeries[] = split
    ? split.series
        .slice(0, Y_KEYS.length)
        .map((s, k) => ({ key: Y_KEYS[k], label: s.label, values: s.values, color: color(k) }))
    : [{ key: "s0", label: config.y.aggregate, values: data.series.map(figure), color: color(0) }];
  const rows = raw.map((_, i) => {
    const row: PlotRow = { i };
    for (const s of series) row[s.key] = s.values[i] ?? 0;
    return row;
  });
  const layout: ChartModel["layout"] = !split
    ? "single"
    : config.kind === "line"
      ? "lines"
      : config.stack === "grouped"
        ? "grouped"
        : "stacked";
  const empty = split ? split.labels.length === 0 || split.series.length === 0 : data.series.length === 0;
  return { kind: config.kind, layout, full, short, series, rows, empty };
}

/** What a press on bucket `i` reads out: its full name, then each series' exact value (named when there are several). */
export function readouts(model: Pick<ChartModel, "full" | "series">, fmt: Fmt): string[] {
  const named = model.series.length > 1;
  return model.full.map(
    (label, i) =>
      `${label} · ${model.series.map((s) => `${named ? `${s.label} ` : ""}${fmt(s.values[i] ?? 0).full}`).join(" · ")}`,
  );
}

const sum = (values: number[]) => values.reduce((t, v) => t + v, 0);
const pct = (v: number, total: number) => (total > 0 ? Math.round((v / total) * 100) : 0);

/** A pie's slices, a colour each, with their share of the whole. */
export function pieSlices(model: Pick<ChartModel, "full" | "series">, colors: string[]) {
  const values = model.series[0]?.values ?? [];
  const total = sum(values);
  return model.full.map((label, i) => ({
    label,
    amount: values[i] ?? 0,
    share: pct(values[i] ?? 0, total),
    color: colors.length ? colors[i % colors.length] : "",
  }));
}

/** The sentence VoiceOver reads for a chart: its shape and the figures that matter. */
export function chartSummary(model: ChartModel, fmt: Fmt): string {
  if (model.empty) return "No data yet.";
  const n = model.full.length;
  const points = `${n} ${n === 1 ? "bucket" : "buckets"}`;
  if (model.kind === "pie") {
    const slices = pieSlices(model, []);
    return `Pie chart: ${slices.map((s) => `${s.label} ${fmt(s.amount).full} (${s.share}%)`).join(", ")}.`;
  }
  if (model.layout !== "single") {
    const shape = { stacked: "Stacked bar", grouped: "Grouped bar", lines: "Line", single: "" }[model.layout];
    return `${shape} chart of ${model.series.length} series over ${points}: ${model.series
      .map((s) => `${s.label} totals ${fmt(sum(s.values)).full}`)
      .join(", ")}.`;
  }
  const values = model.series[0].values;
  const hi = values.indexOf(Math.max(...values));
  const lo = values.indexOf(Math.min(...values));
  const parts = [
    `highest ${model.full[hi]} at ${fmt(values[hi]).full}`,
    n > 1 ? `lowest ${model.full[lo]} at ${fmt(values[lo]).full}` : null,
    model.kind === "line" && n > 1 ? `latest ${model.full[n - 1]} at ${fmt(values[n - 1]).full}` : null,
  ].filter(Boolean);
  return `${model.kind === "bar" ? "Bar" : "Line"} chart of ${points}: ${parts.join(", ")}.`;
}

/**
 * A #rrggbb colour mixed with white, keeping `keep` (0..1) of it: a solid tint rather than opacity (web
 * FunnelComponent `tint`). Any other notation is returned as it is.
 */
export function tint(color: string, keep: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return color;
  const mix = (i: number) =>
    Math.round(parseInt(color.slice(i, i + 2), 16) * keep + 255 * (1 - keep))
      .toString(16)
      .padStart(2, "0");
  return `#${mix(1)}${mix(3)}${mix(5)}`;
}

/** A funnel band never narrows below this share of the widest, so an empty stage still shows (web minSize 8%). */
export const FUNNEL_MIN = 0.08;

export type FunnelBand = { label: string; amount: number; share: string; color: string; top: number; bottom: number };

/**
 * The funnel's bands in choice order (not sorted: a stage larger than the one before shows as it is): each as wide
 * as its value against the widest (`top`), narrowing to the next stage's width (`bottom`), in one data colour fading
 * stage by stage (white at falling strengths on colour). `share` is its part of the first stage.
 */
export function funnelBands(stages: SeriesPoint[], color: string, onColor: boolean): FunnelBand[] {
  const max = Math.max(0, ...stages.map(figure));
  const first = stages[0] ? figure(stages[0]) : 0;
  const width = (v: number) => (max > 0 ? Math.max(FUNNEL_MIN, v / max) : FUNNEL_MIN);
  return stages.map((s, i) => {
    const keep = 1 - (0.6 * i) / Math.max(1, stages.length - 1);
    const amount = figure(s);
    const top = width(amount);
    const next = stages[i + 1];
    return {
      label: s.label,
      amount,
      share: funnelShare(amount, first),
      color: onColor ? `rgba(255,255,255,${(0.3 + 0.65 * keep).toFixed(2)})` : tint(color, keep),
      top,
      bottom: next ? width(figure(next)) : Math.max(FUNNEL_MIN, top * 0.8),
    };
  });
}

/** A stage's share of the first stage, or a dash when the first is empty. */
export const funnelShare = (v: number, first: number) => (first > 0 ? `${Math.round((v / first) * 100)}%` : "–");

/** The card's hint: how many of the first stage reach the last (web FunnelComponent `conversion`). */
export function funnelConversion(stages: SeriesPoint[]): string | undefined {
  const first = stages[0] ? figure(stages[0]) : 0;
  const last = stages[stages.length - 1];
  return stages.length > 1 && first > 0 ? `${funnelShare(figure(last), first)} reach ${last.label}` : undefined;
}

export function funnelSummary(stages: SeriesPoint[], fmt: Fmt): string {
  if (stages.length === 0) return "No stages.";
  const first = stages[0];
  return `Funnel of ${stages.length} ${stages.length === 1 ? "stage" : "stages"}: ${stages
    .map((s, i) =>
      i === 0
        ? `${s.label} ${fmt(figure(s)).full}`
        : `${s.label} ${fmt(figure(s)).full}, ${funnelShare(figure(s), figure(first))} of ${first.label}`,
    )
    .join("; ")}.`;
}

/** A burn-down read aloud: what is left (or over), what is spent, the verdict, and how far into the period. */
export function burndownSummary(
  pace: ReturnType<typeof burndownPace>,
  budget: number,
  spent: number,
  verdict: string,
  fmt: Fmt,
): string {
  const left = `${fmt(Math.abs(pace.left)).full} ${pace.left < 0 ? "over" : "left"} of a ${fmt(budget).full} budget`;
  return `${left}, ${fmt(spent).full} spent. ${verdict}. Day ${pace.elapsed} of ${pace.total}.`;
}
