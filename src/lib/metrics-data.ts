/**
 * Reads behind the number components (goal, streak, leaderboard) and the summary card's "vs previous period". Thin
 * compositions of the loaders in ./records.ts, so they stay bounded, parameterised and filtered the same way: each
 * passes the page filters (`filters`) through to the loader, which ANDs them in (`pageWhere`). A figure's `only` (one
 * kind of entry, e.g. water in a table of drinks) joins them as one more filter on its own collection (`narrowed`).
 */
import { addLocalDays, localToday } from "@/lib/format";
import { onlyFilters, type PageFilter } from "@/lib/page-filters";
import { dayBuckets, seriesData, streakDays, summaryValue, type RecordCol, type SeriesPoint } from "@/lib/records";
import { periodElapsed, STREAK_STRIP_DAYS } from "@/lib/records-shape";
import type { GoalConfig, LeaderboardConfig, StreakConfig, SummaryCardConfig, SummaryCompareConfig } from "@/lib/registry/components";
import type { GoalData, StreakData, SummaryData } from "@storelah/shared/records/component-data";
import type { Only } from "@storelah/shared/registry/module";

export { periodElapsed, STREAK_STRIP_DAYS };

// The result types live in the shared package; re-exported for the web importers.
export type { GoalData, StreakData, StreakDay, SummaryData } from "@storelah/shared/records/component-data";

/** A collection as the figures read it: the loaders' columns plus its key (a filter names its collection). */
type FigureCol = RecordCol & { key: string };

/** The page filters with the figure's `only`. */
const narrowed = (col: FigureCol, only: Only | undefined, filters: PageFilter[] | undefined): PageFilter[] => [...(filters ?? []), ...onlyFilters(col, only)];

export async function goalData(tenantId: string, col: FigureCol, cfg: GoalConfig, pageFilters?: PageFilter[]): Promise<GoalData> {
  const value = await summaryValue(tenantId, col, cfg, narrowed(col, cfg.only, pageFilters));
  return { value, pace: cfg.pace === false ? null : periodElapsed(cfg.period) };
}

export async function streakData(tenantId: string, col: FigureCol, cfg: StreakConfig, pageFilters?: PageFilter[]): Promise<StreakData> {
  const filters = narrowed(col, cfg.only, pageFilters);
  const today = localToday();
  const threshold = cfg.field && cfg.min != null ? { field: cfg.field, min: cfg.min } : null;
  const dateField = col.dateFieldKey;
  const [streak, buckets] = await Promise.all([
    streakDays(tenantId, col, threshold ?? {}, filters),
    dateField
      ? dayBuckets(
          tenantId,
          col,
          { dateField, range: { from: addLocalDays(today, 1 - STREAK_STRIP_DAYS), to: addLocalDays(today, 1) }, aggregate: threshold ? "sum" : "count", field: threshold?.field },
          filters,
        )
      : Promise.resolve([]),
  ]);
  const byDay = new Map(buckets.map((b) => [b.day, b]));
  const days = Array.from({ length: STREAK_STRIP_DAYS }, (_, i) => {
    const day = addLocalDays(today, i + 1 - STREAK_STRIP_DAYS);
    const b = byDay.get(day);
    return { day, met: !!b && (threshold ? b.value >= threshold.min : b.count > 0) };
  });
  return { streak, days, today };
}

export async function leaderboardData(tenantId: string, col: RecordCol, cfg: LeaderboardConfig, filters?: PageFilter[]): Promise<SeriesPoint[]> {
  return seriesData(
    tenantId,
    col,
    {
      x: { field: cfg.groupBy, bucket: "value" },
      y: { aggregate: cfg.aggregate, field: cfg.aggregate === "count" ? undefined : cfg.field },
      order: "value_desc",
      limit: cfg.limit ?? 5,
      period: cfg.period,
    },
    filters,
  );
}

export async function summaryData(tenantId: string, col: FigureCol, cfg: SummaryCardConfig & SummaryCompareConfig, pageFilters?: PageFilter[]): Promise<SummaryData> {
  const filters = narrowed(col, cfg.only, pageFilters);
  const compare = cfg.compare === "previous" && cfg.period !== "all";
  const [value, previous] = await Promise.all([summaryValue(tenantId, col, cfg, filters), compare ? summaryValue(tenantId, col, cfg, filters, true) : Promise.resolve(null)]);
  return { value, previous };
}
