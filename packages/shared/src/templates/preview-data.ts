/**
 * The loaders of the web's src/lib/records.ts, records-charts.ts, metrics-data.ts and records-lists.ts, run in memory over a
 * template's sample entries (sample.ts) instead of in the database: a template preview draws the same components with
 * the same props the real app hands them, with no database and no account. One function per component type, each
 * returning exactly what that type's view loads live (src/components/renderer/views/<type>.tsx: its `load` calls the
 * SQL one). previewComponentData (preview-overview.ts) picks each type's function here.
 *
 * Same semantics as the SQL: periods in the app time zone (bounded on both ends),
 * buckets by local day / Monday of the week / month, select values labelled by their choice label and ordered by
 * choice, the same caps (90 date buckets, 50 value buckets, MAX_SERIES with "Other", 20 upcoming, 12 columns of at
 * most 10 cards, 24 custom rows), empty aggregates as 0, figures rounded to cents. A collection's date (occurred_at)
 * is its date field's value, else the moment the preview is drawn. When an entry was saved (created_at) is the time the
 * spec's preview gives it (`preview.added`), else its date for a table that files entries as they happen (its date
 * defaults to now); a planned one (a to-do's due) with no saved time stands in as a few days to a month before the
 * earlier of its date and now.
 *
 * Pure and deterministic: (spec, records, today) in, props out. No clock, no I/O.
 */
import type { CollectionDTO, FieldDTO } from "../domain/dto";
import { addLocalDays } from "../format";
import { locationText } from "../location";
import { mergeHeatmapData } from "../render/heatmap";
import { finishBlocks, planBlocks, type PlanOptions, type ReadJob } from "../blocks/data";
import type { MoneyFacts } from "../money/values";
import type { BlocksConfig } from "../registry/types/blocks";
import type { BlockReadResult, BlocksData, CalendarDay, CustomResult, DayBucket, GroupedSeries, RowGroup, SeriesPoint, Streak, TablePage, UpcomingRow, WeekdayHourBucket } from "../records/component-data";
import {
  MAX_CUSTOM_ROWS,
  MAX_DATE_BUCKETS,
  MAX_DAY_SPAN,
  MAX_GROUPS,
  MAX_PAGE_SIZE,
  MAX_PER_GROUP,
  MAX_SERIES,
  MAX_UPCOMING,
  MAX_VALUE_BUCKETS,
  bucketLabel,
  NONE_BUCKET,
  NONE_LABEL,
  OTHER_SERIES,
  PAGE_SIZE,
  periodElapsed,
  periodRange,
  previousPeriodToDate,
  round2,
  STREAK_STRIP_DAYS,
  type DayRange,
} from "../records/shape";
import { KANBAN_DEFAULTS, UPCOMING_DEFAULTS, type BurndownConfig, type CalendarConfig, type ChartConfig, type ChartSeriesOptions, type FilterChipsConfig, type FunnelConfig, type GoalConfig, type HeatmapConfig, type KanbanConfig, type LeaderboardConfig, type StreakConfig, type SummaryCardConfig, type SummaryCompareConfig, type TableConfig, type UpcomingConfig } from "../registry/components";
import type { CustomFilter, CustomQuery } from "../registry/custom";
import type { Only } from "../registry/module";
import { isYes, onlyFilters } from "../records/filters";
import { pickDateFieldKey } from "../registry/fields";
import type { Period } from "../registry/vocab";
import type { SampleRow } from "./sample";
import type { TemplateCollection, TemplateSpec } from "./spec";
import type { WidgetConfig } from "../registry/types/widget";
import type { GroupPoint, ItemRow, ProgressLine, TopValue, WidgetData } from "../widgets/data";
import { addedBefore, dueBefore, PROGRESS_LINES, progressRange, progressWeeks, weekStreak } from "../widgets/derive";

// ---- tables in memory ------------------------------------------------------------------------------------------------

/**
 * One sample entry as a record: `seq` in insertion order (the sample's oldest first), `at` its occurred_at (ms),
 * `created` its created_at (ms).
 */
export type PreviewEntry = { id: string; seq: number; data: SampleRow; at: number; created: number };

/** A collection as the web loads it (src/lib/apps.ts CollectionWithFields): the wire shape with a Date timestamp. */
export type PreviewCollection = Omit<CollectionDTO, "createdAt"> & Required<Pick<CollectionDTO, "writePolicy" | "schemaLocked" | "signedFieldKey">> & { createdAt: Date };
type Field = FieldDTO;

/** A template table, shaped like one loaded from the database, with its entries. */
export type PreviewTable = { col: PreviewCollection; entries: PreviewEntry[] };

const CREATED = new Date("2026-01-01T00:00:00Z");

/** A spec's collection as the CollectionWithFields the components take (ids are made up, stable per key). */
export function previewCollection(c: TemplateCollection): PreviewCollection {
  const id = `preview-${c.key}`;
  return {
    id,
    tenantId: "preview",
    appId: "preview",
    key: c.key,
    label: c.label,
    description: c.description ?? "",
    dateFieldKey: pickDateFieldKey(c.fields),
    position: 0,
    writePolicy: "open",
    schemaLocked: false,
    signedFieldKey: null,
    createdAt: CREATED,
    fields: c.fields.map((f, position) => ({
      id: `${id}-${f.key}`,
      tenantId: "preview",
      collectionId: id,
      key: f.key,
      label: f.label,
      type: f.type,
      required: false,
      options: f.options,
      description: f.description ?? "",
      position,
    })),
  };
}

/**
 * Every table of the spec with its sample entries (previewRecords(spec, today)), by collection key. A table's rows the
 * spec's preview gives (`preview.records`) were added when its `preview.added` says.
 */
export function previewTables(spec: Pick<TemplateSpec, "collections" | "preview">, records: Record<string, SampleRow[]>, today: string): Map<string, PreviewTable> {
  // An entry without a date is filed when it was made: the preview's "now", midday of today.
  const now = dayStart(today) + 12 * HOUR;
  return new Map(
    spec.collections.map((c) => {
      const col = previewCollection(c);
      const logged = !!c.fields.find((f) => f.key === col.dateFieldKey)?.options.defaultNow;
      const added = spec.preview?.added?.[c.key];
      const entries = (records[c.key] ?? []).map((data, i) => {
        const at = (col.dateFieldKey ? recordTs(text(data[col.dateFieldKey])) : null) ?? now;
        // Saved as it happened, never after now (a to-do's day defaults to today, and one may be due later); a planned one
        // 1 to 30 days before its date (or before now, when that is earlier).
        const created = added?.[i] ? Date.parse(added[i]) : logged ? Math.min(at, now) : Math.min(at, now) - (1 + ((i * 11) % 30)) * DAY - ((i * 7) % 10) * HOUR;
        return { id: `${c.key}-${i + 1}`, seq: i + 1, data, at, created };
      });
      return [c.key, { col, entries }];
    }),
  );
}

// ---- values, as the SQL reads them -----------------------------------------------------------------------------------

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** APP_TZ's offset (Asia/Kuala_Lumpur, no daylight saving), as records.ts assumes. */
const TZ_OFFSET_MS = 8 * HOUR;

/** The instant a local day starts. */
const dayStart = (day: string) => Date.parse(`${day}T00:00:00+08:00`);

/** data->>key: text, a number or boolean as its JSON text, null for none. */
function text(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "string") return v;
  // A place (the only object a record holds) by its words, as records.ts placeText reads it: never its coordinates.
  if (typeof v === "object" && !Array.isArray(v)) return locationText(v) || null;
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

/** A field's value as a number, null when it is not a JSON number. */
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** record_ts(): a 'YYYY-MM-DD' is local midnight, anything longer an ISO datetime; unparseable is null. */
function recordTs(raw: string | null): number | null {
  if (!raw) return null;
  const t = raw.length === 10 ? dayStart(raw) : Date.parse(raw);
  return Number.isNaN(t) ? null : t;
}

/** An instant in the app time zone: local day, month, hour, minute and ISO weekday (1 Monday .. 7 Sunday). */
function local(ms: number) {
  const d = new Date(ms + TZ_OFFSET_MS);
  const iso = d.toISOString();
  return { day: iso.slice(0, 10), month: iso.slice(0, 7), hour: d.getUTCHours(), time: iso.slice(11, 16), weekday: ((d.getUTCDay() + 6) % 7) + 1 };
}

/** A date field's instant: the entry's occurred_at for the collection's own date field, else its value parsed. */
const tsOf = (t: PreviewTable, e: PreviewEntry, key: string) => (key === t.col.dateFieldKey ? e.at : recordTs(text(e.data[key])));

/** Byte-wise text order, as the database sorts its keys. */
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const fieldOf = (t: PreviewTable, key: string | undefined): Field | undefined => (key ? t.col.fields.find((f) => f.key === key) : undefined);

/**
 * records.ts bucketValueSql: a field's value as the bucket a grouping puts it in, a yes or no as "true" or "false" (isYes,
 * so one never set is "false"), else its text.
 */
const bucketValue = (t: PreviewTable, e: PreviewEntry, key: string): string | null =>
  fieldOf(t, key)?.type === "boolean" ? (isYes(e.data[key]) ? "true" : "false") : text(e.data[key]);
const choicesOf = (t: PreviewTable, key: string) => fieldOf(t, key)?.options.choices ?? [];
const choiceLabels = (t: PreviewTable, key: string) => new Map(choicesOf(t, key).map((c) => [c.value, c.label]));

/** Position of a value among a select field's choices (1-based), null when it is not a choice. */
function choicePosition(t: PreviewTable, key: string, value: string | null): number | null {
  const i = value === null ? -1 : choicesOf(t, key).findIndex((c) => c.value === value);
  return i === -1 ? null : i + 1;
}

const inRange = (ms: number | null, range: DayRange) => ms !== null && ms >= dayStart(range.from) && ms < dayStart(range.to);

/** periodSql: the period bounded on both ends, so an entry dated after it does not count. */
function inPeriod(e: PreviewEntry, period: Period | undefined, today: string): boolean {
  const range = period ? periodRange(period, 0, today) : null;
  return !range || inRange(e.at, range);
}

type Aggregate = ChartConfig["y"]["aggregate"];

/** count(*), or sum / avg / min / max of the field's numbers; 0 when there are none (coalesce). */
function aggregate(entries: PreviewEntry[], agg: Aggregate, field?: string): number {
  if (agg === "count") return entries.length;
  const vs = field ? entries.map((e) => num(e.data[field])).filter((v): v is number => v !== null) : [];
  if (vs.length === 0) return 0;
  if (agg === "sum") return vs.reduce((a, b) => a + b, 0);
  if (agg === "avg") return vs.reduce((a, b) => a + b, 0) / vs.length;
  return agg === "min" ? Math.min(...vs) : Math.max(...vs);
}

// ---- series ----------------------------------------------------------------------------------------------------------

type Bucket = ChartConfig["x"]["bucket"];
type SeriesOrder = "label" | "value_desc" | "choice";
type SeriesSpec = { x: { field: string; bucket: Bucket }; y: { aggregate: Aggregate; field?: string }; order?: SeriesOrder };

/** bucketSql: the raw value ("(none)"), or the local day / Monday of the week / month of a date field ("(no date)"). */
function bucketOf(t: PreviewTable, e: PreviewEntry, x: SeriesSpec["x"]): string {
  if (x.bucket === "value") return bucketValue(t, e, x.field) ?? "(none)";
  const ms = tsOf(t, e, x.field);
  if (ms === null) return "(no date)";
  const l = local(ms);
  if (x.bucket === "day") return l.day;
  if (x.bucket === "week") return addLocalDays(l.day, 1 - l.weekday);
  return l.month;
}

type Group = { x: string; value: number; entries: PreviewEntry[] };

function groupBy(t: PreviewTable, entries: PreviewEntry[], spec: SeriesSpec): Group[] {
  const groups = new Map<string, PreviewEntry[]>();
  for (const e of entries) {
    const x = bucketOf(t, e, spec.x);
    groups.set(x, [...(groups.get(x) ?? []), e]);
  }
  return [...groups].map(([x, es]) => ({ x, value: aggregate(es, spec.y.aggregate, spec.y.field), entries: es }));
}

/** bucketOrder + the bucket cap of seriesSql: newest date buckets, or the first value buckets in `order`. */
function orderBuckets(t: PreviewTable, spec: SeriesSpec, groups: Group[], limit?: number): Group[] {
  const sorted = [...groups].sort((a, b) => {
    if (spec.x.bucket !== "value") return cmp(b.x, a.x);
    if (spec.order === "value_desc") return b.value - a.value || cmp(a.x, b.x);
    if (spec.order === "choice") {
      const pa = choicePosition(t, spec.x.field, a.x) ?? Infinity;
      const pb = choicePosition(t, spec.x.field, b.x) ?? Infinity;
      return pa - pb || cmp(a.x, b.x);
    }
    return cmp(a.x, b.x);
  });
  return sorted.slice(0, Math.min(limit ?? Infinity, spec.x.bucket !== "value" ? MAX_DATE_BUCKETS : MAX_VALUE_BUCKETS));
}

/** seriesPoints: oldest date bucket first, select values by their choice label. */
function toPoints(t: PreviewTable, spec: SeriesSpec, groups: Group[]): SeriesPoint[] {
  const rows = spec.x.bucket !== "value" ? [...groups].reverse() : groups;
  const label = choiceLabels(t, spec.x.field);
  return rows.map((g) => ({ label: label.get(g.x) ?? g.x, value: round2(g.value) }));
}

type SeriesQuery = SeriesSpec & { limit?: number; period?: Period };

/** seriesData: the buckets of the entries in the period, ordered and capped. */
function seriesData(t: PreviewTable, q: SeriesQuery, today: string, entries = t.entries): SeriesPoint[] {
  const scoped = entries.filter((e) => inPeriod(e, q.period, today));
  return toPoints(t, q, orderBuckets(t, q, groupBy(t, scoped, q), q.limit));
}

/** groupedSeries: the same buckets as seriesData, split by `series`; the largest MAX_SERIES - 1 kept, the rest "Other". */
function groupedSeries(t: PreviewTable, q: SeriesQuery & { series: string; maxSeries?: number }, today: string): GroupedSeries {
  const scoped = t.entries.filter((e) => inPeriod(e, q.period, today));
  const xs = orderBuckets(t, q, groupBy(t, scoped, q), q.limit);
  const keep = Math.max(1, Math.min(q.maxSeries ?? MAX_SERIES, MAX_SERIES) - 1);
  const base = xs.flatMap((g) => g.entries.map((e) => ({ x: g.x, s: text(e.data[q.series]) ?? NONE_BUCKET, e })));
  // Rank the series by weight (the sum's size for a sum, else the entry count), then by key.
  const weights = new Map<string, PreviewEntry[]>();
  for (const b of base) weights.set(b.s, [...(weights.get(b.s) ?? []), b.e]);
  const weightOf = (es: PreviewEntry[]) => (q.y.aggregate === "sum" ? Math.abs(aggregate(es, "sum", q.y.field)) : es.length);
  const ranked = [...weights].map(([s, es]) => ({ s, w: weightOf(es) })).sort((a, b) => b.w - a.w || cmp(a.s, b.s));
  const top = new Set(ranked.slice(0, ranked.length <= keep + 1 ? keep + 1 : keep).map((r) => r.s));

  const labels = (q.x.bucket !== "value" ? [...xs].reverse() : xs).map((g) => g.x);
  const index = new Map(labels.map((x, i) => [x, i]));
  const cells = new Map<string, Map<string, PreviewEntry[]>>();
  for (const b of base) {
    const s = top.has(b.s) ? b.s : OTHER_SERIES;
    if (!cells.has(s)) cells.set(s, new Map());
    const row = cells.get(s)!;
    row.set(b.x, [...(row.get(b.x) ?? []), b.e]);
  }
  const bySeries = new Map<string, number[]>();
  const totals = new Map<string, number>();
  for (const [s, row] of cells) {
    const values = Array<number>(labels.length).fill(0);
    for (const [x, es] of row) {
      const v = aggregate(es, q.y.aggregate, q.y.field);
      values[index.get(x)!] = round2(v);
      totals.set(s, (totals.get(s) ?? 0) + Math.abs(v));
    }
    bySeries.set(s, values);
  }
  const xLabel = choiceLabels(t, q.x.field);
  const sLabel = choiceLabels(t, q.series);
  const choiceOrder = [...sLabel.keys()];
  const rank = (k: string) => (k === OTHER_SERIES ? Infinity : choiceOrder.includes(k) ? choiceOrder.indexOf(k) : choiceOrder.length);
  const keys = [...bySeries.keys()].sort((a, b) => rank(a) - rank(b) || (totals.get(b) ?? 0) - (totals.get(a) ?? 0) || a.localeCompare(b));
  return {
    labels: labels.map((x) => xLabel.get(x) ?? x),
    series: keys.map((k) => ({ key: k, label: k === OTHER_SERIES ? "Other" : (sLabel.get(k) ?? bucketLabel(k)), values: bySeries.get(k)! })),
  };
}

// ---- days ------------------------------------------------------------------------------------------------------------

/** dayBuckets: per local day of `dateField` within the range (at most MAX_DAY_SPAN days, keeping its end), only days with entries. */
function dayBuckets(t: PreviewTable, opts: { dateField: string; range: DayRange; aggregate: "count" | "sum"; field?: string }): DayBucket[] {
  const earliest = addLocalDays(opts.range.to, -MAX_DAY_SPAN);
  const range = { from: opts.range.from < earliest ? earliest : opts.range.from, to: opts.range.to };
  const byDay = new Map<string, PreviewEntry[]>();
  for (const e of t.entries) {
    const ms = tsOf(t, e, opts.dateField);
    if (text(e.data[opts.dateField]) === null || !inRange(ms, range)) continue;
    const day = local(ms!).day;
    byDay.set(day, [...(byDay.get(day) ?? []), e]);
  }
  const sum = opts.aggregate === "sum" ? opts.field : undefined;
  return [...byDay].map(([day, es]) => ({ day, count: es.length, value: round2(sum ? aggregate(es, "sum", sum) : es.length) }));
}

// ---- the components --------------------------------------------------------------------------------------------------

/**
 * The table with only the entries a figure's `only` keeps: pageWhere over onlyFilters, in memory (a select's text is one
 * of the values; a boolean's "false" also keeps an entry where the box was never ticked, isYes).
 */
function narrow(t: PreviewTable, only: Only | undefined): PreviewTable {
  const [f] = onlyFilters(t.col, only);
  if (!f) return t;
  const keep = (v: unknown) => (f.kind === "boolean" ? f.values.includes(isYes(v) ? "true" : "false") : f.values.includes(text(v) ?? ""));
  return { ...t, entries: t.entries.filter((e) => keep(e.data[f.field])) };
}


/** summary_card: the figure over its period and, with compare "previous" (not over all), the previous period's up to the same point (summaryValue). */
export function previewSummary(all: PreviewTable, cfg: SummaryCardConfig & SummaryCompareConfig, today: string): { value: number; previous: number | null } {
  const t = narrow(all, cfg.only);
  const total = (keep: (e: PreviewEntry) => boolean) => round2(aggregate(t.entries.filter(keep), cfg.aggregate, cfg.field));
  const before = cfg.period === "all" ? null : previousPeriodToDate(cfg.period, today);
  return { value: total((e) => inPeriod(e, cfg.period, today)), previous: cfg.compare === "previous" && before ? total((e) => inRange(e.at, before)) : null };
}

/** chart: plain buckets, or with `series` (bar and line) the buckets split into series. */
export function previewChart(t: PreviewTable, cfg: ChartConfig & ChartSeriesOptions, today: string): { series: SeriesPoint[]; grouped?: GroupedSeries } {
  if (!cfg.series || cfg.kind === "pie") return { series: seriesData(t, { x: cfg.x, y: cfg.y }, today) };
  return { series: [], grouped: groupedSeries(t, { x: cfg.x, y: cfg.y, series: cfg.series }, today) };
}

/** funnel: every stage in choice order, 0 for a stage nobody reached. */
export function previewFunnel(t: PreviewTable, cfg: FunnelConfig, today: string): SeriesPoint[] {
  const points = seriesData(t, { x: { field: cfg.stage, bucket: "value" }, y: { aggregate: cfg.aggregate, field: cfg.field }, order: "choice", period: cfg.period }, today);
  const byLabel = new Map(points.map((p) => [p.label, p.value]));
  return choicesOf(t, cfg.stage).map((c) => ({ label: c.label, value: byLabel.get(c.label) ?? 0 }));
}

/**
 * heatmap: the last 365 days by day (year), or weekday x hour over all time (weekday_hour). With `also`, the `others`
 * tables (each by its own date field) count into the same cells.
 */
export function previewHeatmap(
  t: PreviewTable,
  cfg: HeatmapConfig,
  today: string,
  others: readonly { table: PreviewTable; dateField: string }[] = [],
): { days: DayBucket[]; cells: WeekdayHourBucket[] } {
  const one = (table: PreviewTable, dateField: string, field: string | undefined) => heatmapOf(table, { ...cfg, dateField, field }, today);
  return mergeHeatmapData([one(t, cfg.dateField, cfg.field), ...others.map((o) => one(o.table, o.dateField, undefined))]);
}

function heatmapOf(t: PreviewTable, cfg: HeatmapConfig, today: string): { days: DayBucket[]; cells: WeekdayHourBucket[] } {
  if (cfg.layout === "year") {
    const range = { from: addLocalDays(today, -364), to: addLocalDays(today, 1) };
    return { days: dayBuckets(t, { dateField: cfg.dateField, aggregate: cfg.aggregate, field: cfg.field, range }), cells: [] };
  }
  const cells = new Map<string, { weekday: number; hour: number; entries: PreviewEntry[] }>();
  for (const e of t.entries) {
    const ms = tsOf(t, e, cfg.dateField);
    if (ms === null) continue;
    const { weekday, hour } = local(ms);
    const key = `${weekday}:${hour}`;
    if (!cells.has(key)) cells.set(key, { weekday, hour, entries: [] });
    cells.get(key)!.entries.push(e);
  }
  return {
    days: [],
    cells: [...cells.values()].map(({ weekday, hour, entries }) => ({
      weekday,
      hour,
      count: entries.length,
      value: round2(cfg.aggregate === "sum" && cfg.field ? aggregate(entries, "sum", cfg.field) : entries.length),
    })),
  };
}

/** burndown: the span (the current week or month, or from..to) and the total of the field per day in it. */
export function previewBurndown(t: PreviewTable, cfg: BurndownConfig, today: string): { range: DayRange; days: DayBucket[] } {
  const range = cfg.from && cfg.to ? { from: cfg.from, to: addLocalDays(cfg.to, 1) } : periodRange(cfg.period ?? "month", 0, today)!;
  return { range, days: dayBuckets(t, { dateField: cfg.dateField, range, aggregate: "sum", field: cfg.field }) };
}

/** goal: the figure over its period, and how far through the period today is (unless `pace: false`). */
export function previewGoal(all: PreviewTable, cfg: GoalConfig, today: string): { value: number; pace: number | null } {
  const t = narrow(all, cfg.only);
  const value = round2(aggregate(t.entries.filter((e) => inPeriod(e, cfg.period, today)), cfg.aggregate, cfg.field));
  return { value, pace: cfg.pace === false ? null : periodElapsed(cfg.period, today) };
}

/** streak: runs of days with an entry (or a day's total reaching `min`) up to today, and the last 14 days' dots. */
export function previewStreak(all: PreviewTable, cfg: StreakConfig, today: string): { streak: Streak; days: { day: string; met: boolean }[]; today: string } {
  const t = narrow(all, cfg.only);
  const threshold = cfg.field && cfg.min != null ? { field: cfg.field, min: cfg.min } : null;
  // streakDays: the window of MAX_DAY_SPAN days up to today, by the collection's date.
  const window = { from: addLocalDays(today, 1 - MAX_DAY_SPAN), to: addLocalDays(today, 1) };
  const perDay = new Map<string, PreviewEntry[]>();
  for (const e of t.entries) {
    if (!inRange(e.at, window)) continue;
    const day = local(e.at).day;
    perDay.set(day, [...(perDay.get(day) ?? []), e]);
  }
  const counted = [...perDay]
    .filter(([, es]) => !threshold || aggregate(es, "sum", threshold.field) >= threshold.min)
    .map(([day]) => day)
    .sort(cmp);
  const runs: { stop: string; len: number }[] = [];
  for (const day of counted) {
    const last = runs[runs.length - 1];
    if (last && addLocalDays(last.stop, 1) === day) {
      last.stop = day;
      last.len++;
    } else runs.push({ stop: day, len: 1 });
  }
  const yesterday = addLocalDays(today, -1);
  const streak: Streak = {
    best: Math.max(0, ...runs.map((r) => r.len)),
    current: Math.max(0, ...runs.filter((r) => r.stop >= yesterday).map((r) => r.len)),
    lastDay: runs.length ? runs[runs.length - 1].stop : null,
  };
  const dateField = t.col.dateFieldKey;
  const strip = { from: addLocalDays(today, 1 - STREAK_STRIP_DAYS), to: addLocalDays(today, 1) };
  const buckets = dateField ? dayBuckets(t, { dateField, range: strip, aggregate: threshold ? "sum" : "count", field: threshold?.field }) : [];
  const byDay = new Map(buckets.map((b) => [b.day, b]));
  const days = Array.from({ length: STREAK_STRIP_DAYS }, (_, i) => {
    const day = addLocalDays(today, i + 1 - STREAK_STRIP_DAYS);
    const b = byDay.get(day);
    return { day, met: !!b && (threshold ? b.value >= threshold.min : b.count > 0) };
  });
  return { streak, days, today };
}

/** leaderboard: the top groups of its period, largest first. */
export function previewLeaderboard(t: PreviewTable, cfg: LeaderboardConfig, today: string): SeriesPoint[] {
  return seriesData(
    t,
    {
      x: { field: cfg.groupBy, bucket: "value" },
      y: { aggregate: cfg.aggregate, field: cfg.aggregate === "count" ? undefined : cfg.field },
      order: "value_desc",
      limit: cfg.limit ?? 5,
      period: cfg.period,
    },
    today,
  );
}

/** calendar: today's month by day, each with its count, heat value and two newest titles. */
export function previewCalendar(t: PreviewTable, cfg: CalendarConfig, today: string): CalendarDay[] {
  const [y, m] = today.split("-").map(Number);
  const month = today.slice(0, 7);
  const range = { from: `${month}-01`, to: `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01` };
  const heatSum = cfg.style === "heatmap" && cfg.heat?.aggregate === "sum" ? cfg.heat.field : undefined;
  const byDay = new Map<string, PreviewEntry[]>();
  for (const e of t.entries) {
    const ms = tsOf(t, e, cfg.dateField);
    if (text(e.data[cfg.dateField]) === null || !inRange(ms, range)) continue;
    const day = local(ms!).day;
    byDay.set(day, [...(byDay.get(day) ?? []), e]);
  }
  return [...byDay].map(([day, es]) => ({
    day,
    count: es.length,
    value: heatSum ? round2(aggregate(es, "sum", heatSum)) : es.length,
    titles: [...es]
      .sort((a, b) => b.seq - a.seq)
      .slice(0, 2)
      .map((e) => e.data[cfg.titleField] ?? null),
  }));
}

/** upcoming: entries from `overdueDays` ago on, soonest first, done ones left out, each with its second line. */
export function previewUpcoming(t: PreviewTable, cfg: UpcomingConfig, today: string): (UpcomingRow & { subtitle?: unknown })[] {
  const overdueDays = cfg.overdueDays ?? UPCOMING_DEFAULTS.overdueDays;
  const limit = cfg.limit ?? UPCOMING_DEFAULTS.limit;
  const from = dayStart(addLocalDays(today, -Math.max(0, Math.min(overdueDays, MAX_DAY_SPAN))));
  const datetime = fieldOf(t, cfg.dateField)?.type === "datetime";
  const due = t.entries
    .map((e) => ({ e, ms: tsOf(t, e, cfg.dateField) }))
    .filter(({ e, ms }) => ms !== null && ms >= from && !(cfg.statusField && cfg.doneValue != null && text(e.data[cfg.statusField]) === cfg.doneValue));
  return due
    .sort((a, b) => a.ms! - b.ms! || a.e.seq - b.e.seq)
    .slice(0, Math.max(1, Math.min(limit, MAX_UPCOMING)))
    .map(({ e, ms }) => {
      const l = local(ms!);
      return {
        id: e.id,
        title: e.data[cfg.titleField] ?? null,
        date: l.day,
        time: datetime ? l.time : null,
        status: cfg.statusField ? text(e.data[cfg.statusField]) : null,
        overdue: l.day < today,
        total: due.length,
        ...(cfg.subtitleField ? { subtitle: e.data[cfg.subtitleField] ?? null } : {}),
      };
    });
}

/** kanban: entries grouped by the select (every choice a column, in order), a few per column, and each column's sum. */
export function previewKanban(t: PreviewTable, cfg: KanbanConfig): { groups: RowGroup[]; sums?: Record<string, number> } {
  const per = Math.max(1, Math.min(cfg.perColumn ?? KANBAN_DEFAULTS.perColumn, MAX_PER_GROUP));
  const field = fieldOf(t, cfg.groupField);
  const byValue = new Map<string | null, PreviewEntry[]>();
  for (const e of t.entries) {
    const g = bucketValue(t, e, cfg.groupField);
    byValue.set(g, [...(byValue.get(g) ?? []), e]);
  }
  // Choice order, then other values, then no value; at most MAX_GROUPS.
  const present = [...byValue.keys()]
    .sort((a, b) => {
      const pa = choicePosition(t, cfg.groupField, a) ?? Infinity;
      const pb = choicePosition(t, cfg.groupField, b) ?? Infinity;
      return pa - pb || (a === null ? 1 : b === null ? -1 : cmp(a, b));
    })
    .slice(0, MAX_GROUPS);
  const groups = new Map<string | null, RowGroup>();
  for (const c of choicesOf(t, cfg.groupField)) groups.set(c.value, { value: c.value, label: c.label, count: 0, rows: [] });
  for (const g of present) {
    const es = byValue.get(g)!;
    if (!groups.has(g)) groups.set(g, { value: g, label: g === null ? NONE_LABEL : field?.type === "boolean" ? (g === "true" ? "Yes" : "No") : g, count: 0, rows: [] });
    const sorted = [...es].sort(cfg.order === "date_asc" ? (a, b) => a.at - b.at || a.seq - b.seq : (a, b) => b.seq - a.seq);
    const group = groups.get(g)!;
    group.count = es.length;
    group.rows = sorted.slice(0, per).map((e) => ({ id: e.id, seq: e.seq, data: e.data }));
  }
  const sumField = fieldOf(t, cfg.sumField);
  const sums = sumField ? Object.fromEntries([...byValue].map(([g, es]) => [g ?? "(none)", round2(aggregate(es, "sum", sumField.key))])) : undefined;
  return { groups: [...groups.values()].slice(0, MAX_GROUPS), sums };
}

/** filter_chips: the field's choices (a boolean's Yes / Not …) and how many entries each would show. */
export function previewFilterChips(t: PreviewTable, cfg: FilterChipsConfig): { choices: { value: string; label: string }[]; counts?: Record<string, number> } {
  const field = fieldOf(t, cfg.field);
  const choices = !field
    ? []
    : field.type === "boolean"
      ? [
          { value: "true", label: field.label },
          { value: "false", label: `Not ${field.label.toLowerCase()}` },
        ]
      : choicesOf(t, cfg.field).map((c) => ({ value: c.value, label: c.label }));
  if (cfg.counts === false) return { choices };
  const counts: Record<string, number> = {};
  for (const e of t.entries) {
    // A boolean filter's "false" also matches an entry where the box was never ticked (bucketValue).
    const v = bucketValue(t, e, cfg.field) ?? "(none)";
    counts[v] = (counts[v] ?? 0) + 1;
  }
  return { choices, counts };
}

/**
 * table: the first page in the table's order and the total. `size`: rows on the page (default the table's own
 * limit or 50); the preview never pages further, so nextCursor is null.
 */
export function previewTable(t: PreviewTable, cfg: TableConfig, size?: number): { initial: TablePage; total: number } {
  const n = size ?? Math.min(cfg.limit ?? PAGE_SIZE, MAX_PAGE_SIZE);
  const rows = sortEntries(t, t.entries, cfg.sort)
    .slice(0, n)
    .map((e) => ({ id: e.id, seq: e.seq, data: e.data, source: "voice" }));
  return { initial: { rows, nextCursor: null }, total: t.entries.length };
}

/** A table's / a rows query's order: newest entry first; by the date field; or by a field's value, nulls last. */
function sortEntries(t: PreviewTable, entries: PreviewEntry[], sort: { field: string; direction: "asc" | "desc" } | undefined, tieDesc = false): PreviewEntry[] {
  if (!sort) return [...entries].sort((a, b) => b.seq - a.seq);
  const sign = sort.direction === "asc" ? 1 : -1;
  if (sort.field === t.col.dateFieldKey) return [...entries].sort((a, b) => sign * (a.at - b.at) || (tieDesc ? b.seq - a.seq : sign * (a.seq - b.seq)));
  const field = fieldOf(t, sort.field);
  const numeric = field?.type === "number" || field?.type === "currency";
  const key = (e: PreviewEntry) => (numeric ? num(e.data[sort.field]) : text(e.data[sort.field]));
  return [...entries].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    if (ka === null || kb === null) return ka === kb ? b.seq - a.seq : ka === null ? 1 : -1;
    const c = typeof ka === "number" ? ka - (kb as number) : cmp(ka, kb as string);
    return sign * c || b.seq - a.seq;
  });
}

/** filterSql: numbers compare as numbers, dates as instants, a yes or no as isYes reads it, everything else as text. */
function matches(t: PreviewTable, e: PreviewEntry, f: CustomFilter): boolean {
  const raw = text(e.data[f.field]);
  if (f.op === "is_empty") return (raw ?? "") === "";
  if (f.op === "not_empty") return (raw ?? "") !== "";
  const v = f.value ?? "";
  if (f.op === "contains") return raw !== null && raw.toLowerCase().includes(String(v).toLowerCase());
  const compare = (a: number | string, b: number | string) => {
    const c = typeof a === "number" ? a - (b as number) : cmp(a, b as string);
    return { eq: c === 0, neq: c !== 0, gt: c > 0, gte: c >= 0, lt: c < 0, lte: c <= 0 }[f.op as "eq"];
  };
  const field = fieldOf(t, f.field);
  if (field && (field.type === "number" || field.type === "currency")) {
    const n = num(e.data[f.field]);
    return n !== null && compare(n, Number(v));
  }
  if (field && (field.type === "date" || field.type === "datetime")) {
    const a = tsOf(t, e, f.field);
    const b = recordTs(String(v));
    return a !== null && b !== null && compare(a, b);
  }
  if (typeof v === "boolean") return isYes(e.data[f.field]) === (isYes(v) === (f.op !== "neq"));
  if (f.op === "neq") return raw !== String(v);
  return raw !== null && compare(raw, String(v));
}

/** custom: every named query of a block view, as customData runs them (value, series or rows; period and filters). */
export function previewCustom(t: PreviewTable, queries: CustomQuery[], today: string): Record<string, CustomResult> {
  const out: Record<string, CustomResult> = {};
  for (const q of queries) {
    const scoped = t.entries.filter((e) => inPeriod(e, q.period, today) && (q.filters ?? []).every((f) => matches(t, e, f)));
    if (q.kind === "value") {
      out[q.name] = { kind: "value", value: round2(aggregate(scoped, q.aggregate ?? "count", q.field)) };
    } else if (q.kind === "series") {
      const spec: SeriesSpec = { x: q.groupBy!, y: { aggregate: q.aggregate ?? "count", field: q.field } };
      out[q.name] = { kind: "series", points: toPoints(t, spec, orderBuckets(t, spec, groupBy(t, scoped, spec), q.limit ?? MAX_CUSTOM_ROWS)) };
    } else {
      const rows = sortEntries(t, scoped, q.sort, true).slice(0, Math.min(q.limit ?? 12, MAX_CUSTOM_ROWS));
      out[q.name] = { kind: "rows", rows: rows.map((e) => e.data) };
    }
  }
  return out;
}

// ---- blocks ----------------------------------------------------------------------------------------------------------

/** records.ts readOrder: newest added first, or by the sort field (nulls last), then the one added first. */
function readOrder(t: PreviewTable, sort: ReadJob["read"]["sort"]): (a: PreviewEntry, b: PreviewEntry) => number {
  if (!sort) return (a, b) => b.seq - a.seq;
  const sign = sort.direction === "asc" ? 1 : -1;
  /** One field's order, empty ones last (Postgres `nulls last`); 0 when the two tie. */
  const by = (key: string) => {
    const field = fieldOf(t, key);
    const value = (e: PreviewEntry): number | string | null => {
      if (key === t.col.dateFieldKey) return e.at;
      if (field?.type === "date" || field?.type === "datetime") return tsOf(t, e, key);
      if (field?.type === "number" || field?.type === "currency") return num(e.data[key]);
      return text(e.data[key]);
    };
    return (a: PreviewEntry, b: PreviewEntry): number => {
      const ka = value(a);
      const kb = value(b);
      if (ka === null || kb === null) return ka === kb ? 0 : ka === null ? 1 : -1;
      return sign * (typeof ka === "number" ? ka - (kb as number) : cmp(ka, kb as string));
    };
  };
  const first = by(sort.field);
  const then = sort.then ? by(sort.then) : () => 0;
  return (a, b) => first(a, b) || then(a, b) || a.seq - b.seq;
}

/** records.ts blockReads over the sample entries: one job's result. */
function blockRead(t: PreviewTable, job: ReadJob): BlockReadResult {
  const q = job.read;
  const dateKey = q.period?.field ?? t.col.dateFieldKey ?? undefined;
  const when = (e: PreviewEntry) => (dateKey ? tsOf(t, e, dateKey) : e.at);
  const inDays = (e: PreviewEntry) => {
    if (!job.range) return true;
    const ms = when(e);
    if (ms === null) return false;
    return (job.range.from === null || ms >= dayStart(job.range.from)) && (job.range.to === null || ms < dayStart(job.range.to));
  };
  const scoped = t.entries.filter((e) => inDays(e) && (q.filters ?? []).every((f) => matches(t, e, f as CustomFilter)));
  if (q.kind === "value") return { kind: "value", value: round2(aggregate(scoped, q.aggregate ?? "count", q.field)) };
  if (q.kind === "series") {
    const spec: SeriesSpec = { x: q.groupBy!, y: { aggregate: q.aggregate ?? "count", field: q.field } };
    const groups = groupBy(t, scoped, spec);
    return {
      kind: "series",
      points: toPoints(t, spec, orderBuckets(t, spec, groups, q.limit ?? MAX_CUSTOM_ROWS)),
      count: groups.length,
      sum: round2(groups.reduce((n, g) => n + g.value, 0)),
    };
  }
  const sorted = [...scoped].sort(readOrder(t, q.sort));
  const row = (e: PreviewEntry) => ({ id: e.id, data: e.data });
  if (q.kind === "rows") return { kind: "rows", rows: sorted.slice(0, Math.min(q.limit ?? 12, MAX_CUSTOM_ROWS)).map(row), count: sorted.length };
  // Each local day with entries, first day first: how many it has, and the first `limit` of them.
  const byDay = new Map<string, PreviewEntry[]>();
  for (const e of sorted) {
    const ms = when(e);
    if (ms === null) continue;
    const day = local(ms).day;
    byDay.set(day, [...(byDay.get(day) ?? []), e]);
  }
  const perDay = Math.min(q.limit ?? MAX_CUSTOM_ROWS, MAX_CUSTOM_ROWS);
  return { kind: "days", days: [...byDay].sort(([a], [b]) => cmp(a, b)).map(([day, es]) => ({ day, count: es.length, rows: es.slice(0, perDay).map(row) })) };
}

/**
 * blocks: the card's plan (../blocks/data.ts) with its reads run over the sample entries, and its engine values worked
 * out by the same engine over `facts` (a spec's `preview.facts`). A money card with no facts can't be previewed.
 */
export function previewBlocks(t: PreviewTable, cfg: BlocksConfig, today: string, tables: ReadonlyMap<string, PreviewTable>, facts?: MoneyFacts | null, opts: Omit<PlanOptions, "today" | "facts"> = {}): BlocksData {
  const plan = planBlocks(cfg, { ...opts, today, facts });
  const results: Record<string, BlockReadResult> = {};
  for (const job of plan.jobs) {
    const table = job.table === t.col.key ? t : tables.get(job.table);
    if (!table) throw new Error(`Unknown table ${job.table}`);
    results[job.id] = blockRead(table, job);
  }
  return finishBlocks(plan, results);
}

// ---- widget ----------------------------------------------------------------------------------------------------------

/** Most entries an entries widget or a to-do list reads (the most a page surface lists). */
const WIDGET_ROWS = 50;
/** Most done to-dos an item board reads, and most groups a top_values widget reads (records.ts MAX_DONE_ITEMS, MAX_TOP_VALUES). */
const WIDGET_DONE_ROWS = 20;
const WIDGET_TOPS = 20;

/**
 * widget: what src/lib/widget-data.ts reads for each kind, over the sample entries. `tables` (every table of the spec)
 * is for an entries widget's `related` counts. Days are by `dateField`, else the table's own date.
 */
export function previewWidget(t: PreviewTable, cfg: WidgetConfig, today: string, tables: ReadonlyMap<string, PreviewTable> = new Map()): WidgetData {
  const dateField = cfg.dateField ?? t.col.dateFieldKey ?? undefined;
  const agg = cfg.aggregate === "max" ? "sum" : cfg.aggregate === "sum" ? "sum" : "count";
  const days = (range: DayRange): DayBucket[] =>
    dateField ? dayBuckets(t, { dateField, range, aggregate: agg, field: agg === "sum" ? cfg.field : undefined }) : [];
  const dayOfEntry = (e: PreviewEntry) => {
    const ms = dateField ? tsOf(t, e, dateField) : e.at;
    return ms === null ? null : local(ms).day;
  };
  const inDays = (range: DayRange) => (e: PreviewEntry) => {
    const ms = dateField ? tsOf(t, e, dateField) : e.at;
    return inRange(ms, range);
  };
  const total = (keep: (e: PreviewEntry) => boolean) => round2(aggregate(t.entries.filter(keep), cfg.aggregate ?? "count", cfg.field));

  switch (cfg.kind) {
    case "total": {
      const period = cfg.period ?? "month";
      const range = periodRange(period, 0, today)!;
      const before = previousPeriodToDate(period, today);
      return {
        kind: "total",
        value: total(inDays(range)),
        previous: cfg.compare === "previous" && before ? total(inDays(before)) : null,
        range,
        count: t.entries.filter(inDays(range)).length,
      };
    }
    case "daily_bars": {
      const n = cfg.days ?? 7;
      return { kind: "daily_bars", days: days({ from: addLocalDays(today, 1 - n), to: addLocalDays(today, 1) }) };
    }
    case "group_share": {
      const how = cfg.aggregate ?? "count";
      const range = cfg.period ? periodRange(cfg.period, 0, today) : null;
      const inSpan = range ? inDays(range) : () => true;
      const groups = groupStats(t, t.entries.filter(inSpan), { groupBy: cfg.groupBy!, aggregate: how, field: cfg.field, dayOf: dayOfEntry, order: cfg.rank ?? "value", today });
      // The period's exact total (not just the groups returned); a max has no total, so its groups are summed.
      const sum = how === "max" ? round2(groups.reduce((s, g) => s + g.value, 0)) : total(inSpan);
      return { kind: "group_share", groups, total: sum };
    }
    case "entries": {
      const sorted = [...t.entries].sort((a, b) => b.at - a.at || b.seq - a.seq);
      const rows = sorted.slice(0, WIDGET_ROWS).map((e) => ({ id: e.id, seq: e.seq, data: e.data, source: "voice" }));
      const other = cfg.related ? tables.get(cfg.related.collection) : undefined;
      if (!cfg.related || !other) return { kind: "entries", rows, total: t.entries.length };
      const relDate = cfg.related.dateField ?? other.col.dateFieldKey ?? undefined;
      const related: Record<string, number> = {};
      const shown = new Set(rows.map((r) => dayOfEntry(t.entries.find((e) => e.id === r.id)!)).filter((d): d is string => !!d));
      for (const e of other.entries) {
        const ms = relDate ? tsOf(other, e, relDate) : e.at;
        if (ms === null) continue;
        const day = local(ms).day;
        if (shown.has(day)) related[day] = (related[day] ?? 0) + 1;
      }
      return { kind: "entries", rows, total: t.entries.length, related };
    }
    case "open_items":
    case "item_board": {
      // itemRows: the due field's own value (an undated to-do has none, not its entry's time), open ones soonest first and
      // undated last, then (item board only) the newest done by doneAtField; `total` counts every open one, `any` says
      // the table has any to-do at all.
      const datetime = fieldOf(t, cfg.dueField)?.type === "datetime";
      const dueMs = (e: PreviewEntry) => (cfg.dueField ? recordTs(text(e.data[cfg.dueField]) || null) : null);
      const doneMs = (e: PreviewEntry) => (cfg.doneAtField ? recordTs(text(e.data[cfg.doneAtField]) || null) : null);
      const toItem = (e: PreviewEntry, done: boolean): ItemRow => {
        const ms = dueMs(e);
        const due = ms === null ? null : local(ms);
        return {
          id: e.id,
          title: cfg.titleField ? (e.data[cfg.titleField] ?? null) : null,
          due: due?.day ?? null,
          time: due && datetime ? due.time : null,
          done,
          doneAt: cfg.doneAtField ? text(e.data[cfg.doneAtField]) || null : null,
          added: new Date(e.created).toISOString(),
        };
      };
      const isDone = (e: PreviewEntry) => !!cfg.doneField && isYes(e.data[cfg.doneField]);
      const nullsLast = (a: number | null, b: number | null, sign: 1 | -1) => (a === null ? (b === null ? 0 : 1) : b === null ? -1 : sign * (a - b));
      // A list of what is due by its period's end holds only dated ones before it; a waiting list only those added
      // before its day, longest waiting first.
      const before = dueBefore(cfg, today);
      const addedBy = addedBefore(cfg, today);
      const kept = (e: PreviewEntry) => {
        const due = dueMs(e);
        if (before && !(due !== null && due < dayStart(before))) return false;
        return !addedBy || e.created < dayStart(addedBy);
      };
      const open = t.entries
        .filter((e) => !isDone(e) && kept(e))
        .sort((a, b) => (addedBy ? a.created - b.created : 0) || nullsLast(dueMs(a), dueMs(b), 1) || a.seq - b.seq);
      const done =
        cfg.kind === "item_board"
          ? t.entries
              .filter(isDone)
              .sort((a, b) => nullsLast(doneMs(a), doneMs(b), -1) || b.seq - a.seq)
              .slice(0, WIDGET_DONE_ROWS)
          : [];
      return { kind: cfg.kind, items: [...open.slice(0, WIDGET_ROWS).map((e) => toItem(e, false)), ...done.map((e) => toItem(e, true))], total: open.length, any: t.entries.length > 0 };
    }
    case "week_bars": {
      const range = periodRange("week", 0, today)!;
      const before = previousPeriodToDate("week", today)!;
      return { kind: "week_bars", days: days(range), previous: cfg.compare === "previous" ? total(inDays(before)) : null };
    }
    case "week_days": {
      const range = periodRange("week", 0, today)!;
      // With a weekly streak, the 52 weeks to this one (the days of this week among them).
      const history = cfg.status === "week_streak" ? days({ from: addLocalDays(range.from, -7 * 51), to: addLocalDays(today, 1) }) : null;
      const window = { from: addLocalDays(today, 1 - MAX_DAY_SPAN), to: addLocalDays(today, 1) };
      const active = [...new Set(t.entries.filter(inDays(window)).map(dayOfEntry).filter((d): d is string => !!d))].sort(cmp);
      const runs: { stop: string; len: number }[] = [];
      for (const day of active) {
        const last = runs[runs.length - 1];
        if (last && addLocalDays(last.stop, 1) === day) {
          last.stop = day;
          last.len++;
        } else runs.push({ stop: day, len: 1 });
      }
      const yesterday = addLocalDays(today, -1);
      const streak: Streak = {
        current: Math.max(0, ...runs.filter((r) => r.stop >= yesterday).map((r) => r.len)),
        best: Math.max(0, ...runs.map((r) => r.len)),
        lastDay: runs.length ? runs[runs.length - 1].stop : null,
      };
      if (!history) return { kind: "week_days", days: days(range), streak };
      const week = history.filter((b) => b.day >= range.from && b.day < range.to);
      return { kind: "week_days", days: week, streak, weeks: weekStreak(today, history, cfg.goal ?? 1) };
    }
    case "heatmap": {
      const monday = periodRange("week", 0, today)!.from;
      return { kind: "heatmap", days: days({ from: addLocalDays(monday, -7 * 51), to: addLocalDays(today, 1) }) };
    }
    case "top_values": {
      // groupMaxRows: a text group matched without case or surrounding spaces and shown as last written (a select by its
      // choice label); the best value, first reached (earliest day, then entry); nothing dated after today.
      const labels = cfg.groupBy ? choiceLabels(t, cfg.groupBy) : new Map<string, string>();
      const groups = new Map<string, { label: string; labelSeq: number; best: { value: number; day: string; seq: number } }>();
      for (const e of t.entries) {
        const group = cfg.groupBy ? bucketValue(t, e, cfg.groupBy)?.trim() : undefined;
        const value = cfg.field ? num(e.data[cfg.field]) : null;
        const day = dayOfEntry(e);
        if (!group || value === null || !day || day > today) continue;
        const key = group.toLowerCase();
        const g = groups.get(key);
        if (!g) {
          groups.set(key, { label: group, labelSeq: e.seq, best: { value, day, seq: e.seq } });
          continue;
        }
        if (e.seq > g.labelSeq) Object.assign(g, { label: group, labelSeq: e.seq });
        const b = g.best;
        if (value > b.value || (value === b.value && (day < b.day || (day === b.day && e.seq < b.seq)))) g.best = { value, day, seq: e.seq };
      }
      const tops: TopValue[] = [...groups]
        .sort(([ka, a], [kb, b]) => b.best.value - a.best.value || cmp(ka, kb))
        .slice(0, WIDGET_TOPS)
        .map(([, g]) => ({ group: labels.get(g.label) ?? g.label, value: round2(g.best.value), day: g.best.day }));
      return { kind: "top_values", tops };
    }
    case "progress": {
      // progressRows: the groups with the most entries holding a value over the weeks read, each its figure per week.
      const range = progressRange(today, progressWeeks(cfg));
      return { kind: "progress", lines: progressLines(t, t.entries.filter(inDays(range)), cfg, dayOfEntry) };
    }
    case "cost_per_use": {
      // The days of the period so far with an entry.
      const range = periodRange(cfg.period ?? "month", 0, today)!;
      const to = range.to < addLocalDays(today, 1) ? range.to : addLocalDays(today, 1);
      return { kind: "cost_per_use", used: days({ from: range.from, to }).filter((b) => b.count > 0).length };
    }
  }
}

/**
 * groupStats (records.ts): per group of `groupBy`, its aggregate, how many entries it holds and its latest local day up
 * to today. A text group is matched without case or surrounding spaces and shown as last written; a select by its
 * value, labelled by its choice; none is "(none)". Largest first, or most entries first, at most MAX_VALUE_BUCKETS.
 */
function groupStats(
  t: PreviewTable,
  entries: PreviewEntry[],
  q: { groupBy: string; aggregate: Aggregate; field?: string; dayOf: (e: PreviewEntry) => string | null; order: "value" | "count"; today: string },
): GroupPoint[] {
  const isText = fieldOf(t, q.groupBy)?.type !== "select";
  const labels = choiceLabels(t, q.groupBy);
  const groups = new Map<string, { label: string; labelSeq: number; rows: PreviewEntry[]; last: string | null }>();
  for (const e of entries) {
    const raw = bucketValue(t, e, q.groupBy)?.trim() || "(none)";
    const key = isText ? raw.toLowerCase() : raw;
    const g = groups.get(key) ?? { label: raw, labelSeq: e.seq, rows: [], last: null };
    if (e.seq > g.labelSeq) Object.assign(g, { label: raw, labelSeq: e.seq });
    g.rows.push(e);
    const day = q.dayOf(e);
    if (day && day <= q.today && (!g.last || day > g.last)) g.last = day;
    groups.set(key, g);
  }
  return [...groups]
    .map(([key, g]) => ({ key, label: labels.get(g.label) ?? g.label, value: round2(aggregate(g.rows, q.aggregate, q.field)), count: g.rows.length, last: g.last }))
    .sort((a, b) => (q.order === "count" ? b.count - a.count : 0) || b.value - a.value || cmp(a.key, b.key))
    .slice(0, MAX_VALUE_BUCKETS)
    .map(({ label, value, count, last }) => ({ label, value, count, last }));
}

/**
 * progressRows (records.ts): the PROGRESS_LINES groups with the most entries that hold a value of `field` (any entry
 * for a count), each its aggregate per week (the Monday), oldest first, with the `detailField` value of the entry that
 * set a week's max (the most of it on a tie, then the latest). Groups matched as top_values matches them.
 */
function progressLines(t: PreviewTable, entries: PreviewEntry[], cfg: WidgetConfig, dayOf: (e: PreviewEntry) => string | null): ProgressLine[] {
  const how = cfg.aggregate ?? "count";
  const labels = cfg.groupBy ? choiceLabels(t, cfg.groupBy) : new Map<string, string>();
  const isText = fieldOf(t, cfg.groupBy)?.type !== "select";
  const groups = new Map<string, { label: string; labelSeq: number; rows: (PreviewEntry & { week: string })[] }>();
  for (const e of entries) {
    const raw = cfg.groupBy ? bucketValue(t, e, cfg.groupBy)?.trim() : undefined;
    const day = dayOf(e);
    if (!raw || !day || (how !== "count" && num(cfg.field ? e.data[cfg.field] : null) === null)) continue;
    const key = isText ? raw.toLowerCase() : raw;
    const g = groups.get(key) ?? { label: raw, labelSeq: e.seq, rows: [] };
    if (e.seq > g.labelSeq) Object.assign(g, { label: raw, labelSeq: e.seq });
    g.rows.push({ ...e, week: periodRange("week", 0, day)!.from });
    groups.set(key, g);
  }
  const detail = (e: PreviewEntry) => (cfg.detailField ? num(e.data[cfg.detailField]) : null);
  const value = (e: PreviewEntry) => (cfg.field ? num(e.data[cfg.field]) : null);
  const desc = (a: number | null, b: number | null) => (a === null ? (b === null ? 0 : 1) : b === null ? -1 : b - a);
  return [...groups]
    .sort(([ka, a], [kb, b]) => b.rows.length - a.rows.length || cmp(ka, kb))
    .slice(0, PROGRESS_LINES)
    .map(([, g]) => {
      const weeks = new Map<string, PreviewEntry[]>();
      for (const r of g.rows) weeks.set(r.week, [...(weeks.get(r.week) ?? []), r]);
      const points = [...weeks]
        .sort(([a], [b]) => cmp(a, b))
        .map(([week, rows]) => {
          const top = [...rows].sort((a, b) => desc(value(a), value(b)) || desc(detail(a), detail(b)) || b.seq - a.seq)[0];
          return { week, value: round2(aggregate(rows, how, cfg.field)), detail: cfg.detailField ? detail(top) : null };
        });
      return { group: labels.get(g.label) ?? g.label, count: g.rows.length, points };
    });
}
