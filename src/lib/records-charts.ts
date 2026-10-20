/**
 * Reads for the chart components (src/lib/registry/types: funnel, heatmap, burndown, and chart's stacked /
 * grouped series). Each one is a thin shape over the shared loaders of src/lib/records.ts, so the SQL, its bounds and
 * the page filters stay in one place; this file only picks the query and fills what SQL leaves out (empty stages).
 */
import { mergeHeatmapData } from "@storelah/shared/render/heatmap";
import { addLocalDays, localToday } from "@/lib/format";
import type { PageFilter } from "@/lib/page-filters";
import {
  chartSeries,
  dayBuckets,
  groupedSeries,
  periodRange,
  seriesData,
  weekdayHourBuckets,
  type DayBucket,
  type DayRange,
  type GroupedSeries,
  type RecordCol,
  type SeriesPoint,
  type WeekdayHourBucket,
} from "@/lib/records";
import type { BurndownConfig, ChartConfig, ChartSeriesOptions, FunnelConfig, HeatmapConfig } from "@/lib/registry/components";

type Col = RecordCol;

/** Another collection of the app by key, with the page filters narrowed to it (undefined for an unknown key). */
export type RelatedCol = (key: string) => { col: Col; filters: PageFilter[] } | undefined;

/**
 * A chart, with its series split when `config.series` is set (bar and line; a pie ignores it): `grouped` holds the
 * buckets and up to six series (groupedSeries). Without a split, `series` as chartSeries returns it.
 */
export async function chartData(
  tenantId: string,
  col: Col,
  cfg: ChartConfig & ChartSeriesOptions,
  filters?: PageFilter[],
): Promise<{ series: SeriesPoint[]; grouped?: GroupedSeries }> {
  if (!cfg.series || cfg.kind === "pie") return { series: await chartSeries(tenantId, col, cfg, filters) };
  return { series: [], grouped: await groupedSeries(tenantId, col, { x: cfg.x, y: cfg.y, series: cfg.series }, filters) };
}

/**
 * Every stage of a funnel in choice order, 0 for a stage nobody reached. Entries outside the choices (no stage, or a
 * value that is no longer a choice) are left out: they belong to no stage.
 */
export async function funnelStages(tenantId: string, col: Col, cfg: FunnelConfig, filters?: PageFilter[]): Promise<SeriesPoint[]> {
  const points = await seriesData(
    tenantId,
    col,
    { x: { field: cfg.stage, bucket: "value" }, y: { aggregate: cfg.aggregate, field: cfg.field }, order: "choice", period: cfg.period },
    filters,
  );
  const choices = col.fields.find((f) => f.key === cfg.stage)?.options.choices ?? [];
  // seriesData labels a choice by its label, so match on that.
  const byLabel = new Map(points.map((p) => [p.label, p.value]));
  return choices.map((c) => ({ label: c.label, value: byLabel.get(c.label) ?? 0 }));
}

/**
 * A heatmap's cells: the last 365 days by day (year), or weekday x hour over all time (weekday_hour). With `also`, each
 * further collection (found through `related`, with its own page filters) is counted by its own date field and added
 * into the same cells; one the app no longer has is skipped.
 */
export async function heatmapData(
  tenantId: string,
  col: Col,
  cfg: HeatmapConfig,
  filters?: PageFilter[],
  related?: RelatedCol,
): Promise<{ days: DayBucket[]; cells: WeekdayHourBucket[] }> {
  const today = localToday();
  const range = { from: addLocalDays(today, -364), to: addLocalDays(today, 1) };
  // `field` is given every time: a default would turn an explicit undefined (the other tables, which count) into cfg.field.
  const one = async (c: Col, dateField: string, f: PageFilter[] | undefined, field: string | undefined) => {
    const opts = { dateField, aggregate: cfg.aggregate, field };
    if (cfg.layout === "weekday_hour") return { days: [], cells: await weekdayHourBuckets(tenantId, c, opts, f) };
    return { days: await dayBuckets(tenantId, c, { ...opts, range }, f), cells: [] };
  };
  const others = (cfg.also ?? []).flatMap((o) => {
    const r = related?.(o.collection);
    return r ? [one(r.col, o.dateField, r.filters, undefined)] : [];
  });
  return mergeHeatmapData(await Promise.all([one(col, cfg.dateField, filters, cfg.field), ...others]));
}

/** The span a burndown covers: the current week or month, or from..to (to inclusive), as a half-open DayRange. */
export function burndownRange(cfg: Pick<BurndownConfig, "period" | "from" | "to">): DayRange {
  if (cfg.from && cfg.to) return { from: cfg.from, to: addLocalDays(cfg.to, 1) };
  return periodRange(cfg.period ?? "month")!;
}

/** The days of a burndown's span with their total of the field. */
export async function burndownDays(tenantId: string, col: Col, cfg: BurndownConfig, filters?: PageFilter[]): Promise<DayBucket[]> {
  return dayBuckets(tenantId, col, { dateField: cfg.dateField, range: burndownRange(cfg), aggregate: "sum", field: cfg.field }, filters);
}
