/**
 * What a widget reads (the web view's `load`, so also GET /api/apps/[slug]/data for the Expo app): one shape per kind
 * (packages/shared/src/widgets/data.ts), composed from the bounded loaders of ./records.ts with the page filters ANDed
 * in. It does not depend on the surface: Home and the app page draw the same data, the shared widgets/surface.ts and
 * widgets/derive.ts decide how much of it each shows. The template previews compute the same in memory
 * (previewWidget in packages/shared/src/templates/preview-data.ts).
 *
 * Windows, by kind:
 *  - total: the period (default month) and, with compare, the previous period to the same day; count = entries in it;
 *  - daily_bars: the last `days` (default 7) days, today last;
 *  - group_share: the period's groups, largest first (at most 50), and the period's exact total;
 *  - entries: the newest 50 by the collection's date, how many there are in all, and `related` counts per day shown;
 *  - open_items / item_board: up to 50 open to-dos (soonest due first) and the 20 newest done;
 *  - week_bars / week_days: this week, Monday to Sunday (week_bars: previous = last week to the same day);
 *  - heatmap: this week and the 51 before it (52 columns);
 *  - top_values: each group's best value, up to 20.
 */
import { localDate } from "@storelah/shared/clock";
import type { WidgetConfig } from "@storelah/shared/registry/types/widget";
import type { DayRange } from "@storelah/shared/records/shape";
import type { WidgetData } from "@storelah/shared/widgets/data";
import type { LoadCtx } from "@/components/renderer/views/view";
import { addLocalDays, APP_TZ } from "@/lib/format";
import {
  countRecords,
  dayBuckets,
  groupMaxRows,
  itemRows,
  rangeValue,
  relatedDayCounts,
  seriesData,
  streakDays,
  tablePage,
  type DayBucket,
} from "@/lib/records";
import { MAX_VALUE_BUCKETS, periodRange, previousPeriodToDate } from "@/lib/records-shape";

/** Most entries an entries widget reads (the most a surface lists). */
export const WIDGET_ENTRY_ROWS = 50;
/** Weeks before this one a heatmap reads: 52 columns in all, enough for 26 weeks set against the 26 before. */
const HEATMAP_WEEKS_BEFORE = 51;

/** A stored date or datetime as its local day: "2026-10-21" as is, an ISO time in the app zone; null for anything else. */
export function localDayOf(value: unknown): string | null {
  if (typeof value !== "string" || value === "") return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : localDate(APP_TZ, new Date(ms));
}

export async function widgetData(ctx: LoadCtx<WidgetConfig>): Promise<WidgetData> {
  const { tenantId, col, config: cfg, filters, today, related } = ctx;
  const dateField = cfg.dateField ?? col.dateFieldKey ?? undefined;
  // Days are summed (sum) or counted (count; max has no per-day meaning, so it sums like the preview).
  const byDay = cfg.aggregate === "sum" || cfg.aggregate === "max" ? ("sum" as const) : ("count" as const);
  const days = (range: DayRange): Promise<DayBucket[]> =>
    dateField ? dayBuckets(tenantId, col, { dateField, range, aggregate: byDay, field: byDay === "sum" ? cfg.field : undefined }, filters) : Promise.resolve([]);
  const value = (range: DayRange | null) => rangeValue(tenantId, col, { aggregate: cfg.aggregate ?? "count", field: cfg.field, dateField, range }, filters);
  const week = periodRange("week", 0, today)!;

  switch (cfg.kind) {
    case "total": {
      const period = cfg.period ?? "month";
      const range = periodRange(period, 0, today)!;
      const before = cfg.compare === "previous" ? previousPeriodToDate(period, today) : null;
      const [v, previous, count] = await Promise.all([
        value(range),
        before ? value(before) : Promise.resolve(null),
        rangeValue(tenantId, col, { aggregate: "count", dateField, range }, filters),
      ]);
      return { kind: "total", value: v, previous, range, count };
    }
    case "daily_bars": {
      const n = cfg.days ?? 7;
      return { kind: "daily_bars", days: await days({ from: addLocalDays(today, 1 - n), to: addLocalDays(today, 1) }) };
    }
    case "group_share": {
      const range = cfg.period ? periodRange(cfg.period, 0, today) : null;
      const aggregate = cfg.aggregate ?? "count";
      const [groups, total] = await Promise.all([
        seriesData(
          tenantId,
          col,
          { x: { field: cfg.groupBy!, bucket: "value" }, y: { aggregate, field: aggregate === "count" ? undefined : cfg.field }, order: "value_desc", limit: MAX_VALUE_BUCKETS, period: cfg.period },
          filters,
        ),
        aggregate === "max" ? Promise.resolve(null) : value(range),
      ]);
      return { kind: "group_share", groups, total: total ?? Math.round(groups.reduce((s, g) => s + g.value, 0) * 100) / 100 };
    }
    case "entries": {
      const sort = col.dateFieldKey ? { field: col.dateFieldKey, direction: "desc" as const } : undefined;
      const [page, total] = await Promise.all([
        tablePage(tenantId, col, { collection: cfg.collection, columns: [], sort, limit: WIDGET_ENTRY_ROWS }, null, filters),
        countRecords(tenantId, col.id, filters),
      ]);
      const other = cfg.related ? related(cfg.related.collection) : undefined;
      if (!cfg.related || !other) return { kind: "entries", rows: page.rows, total };
      const shown = col.dateFieldKey ? page.rows.map((r) => localDayOf(r.data[col.dateFieldKey!])).filter((d): d is string => d !== null) : [];
      const counts = await relatedDayCounts(tenantId, other.col, { days: shown, dateField: cfg.related.dateField }, other.filters);
      return { kind: "entries", rows: page.rows, total, related: counts };
    }
    case "open_items":
    case "item_board": {
      const { items, total } = await itemRows(
        tenantId,
        col,
        { titleField: cfg.titleField!, dueField: cfg.dueField!, doneField: cfg.doneField!, doneAtField: cfg.doneAtField, done: cfg.kind === "open_items" ? 0 : undefined },
        filters,
      );
      return { kind: cfg.kind, items, total };
    }
    case "week_bars": {
      const before = cfg.compare === "previous" ? previousPeriodToDate("week", today) : null;
      const [d, previous] = await Promise.all([days(week), before ? value(before) : Promise.resolve(null)]);
      return { kind: "week_bars", days: d, previous };
    }
    case "week_days": {
      const [d, streak] = await Promise.all([days(week), streakDays(tenantId, col, { dateField }, filters)]);
      return { kind: "week_days", days: d, streak };
    }
    case "heatmap":
      return { kind: "heatmap", days: await days({ from: addLocalDays(week.from, -7 * HEATMAP_WEEKS_BEFORE), to: addLocalDays(today, 1) }) };
    case "top_values":
      return { kind: "top_values", tops: await groupMaxRows(tenantId, col, { groupBy: cfg.groupBy!, field: cfg.field!, dateField }, filters) };
  }
}
