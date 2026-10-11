/**
 * Reads behind the number components (goal, streak, leaderboard) and the summary card's "vs previous period". Thin
 * compositions of the loaders in ./records.ts, so they stay bounded, parameterised and filtered the same way: each
 * passes the page filters (`filters`) through to the loader, which ANDs them in (`pageWhere`).
 */
import { addLocalDays, localToday } from "@/lib/format";
import type { PageFilter } from "@/lib/page-filters";
import { dayBuckets, seriesData, streakDays, summaryValue, type RecordCol, type SeriesPoint, type Streak } from "@/lib/records";
import { periodElapsed, STREAK_STRIP_DAYS } from "@/lib/records-shape";
import type { SummaryCardConfig } from "@/lib/registry/components";
import type { GoalConfig, LeaderboardConfig, StreakConfig, SummaryCompareConfig } from "@/lib/registry/metrics";

export { periodElapsed, STREAK_STRIP_DAYS };

export type GoalData = { value: number; pace: number | null };

export async function goalData(tenantId: string, col: RecordCol, cfg: GoalConfig, filters?: PageFilter[]): Promise<GoalData> {
  const value = await summaryValue(tenantId, col, cfg, filters);
  return { value, pace: cfg.pace === false ? null : periodElapsed(cfg.period) };
}

/** One day of a streak's strip: whether it counted (an entry, or the day's total reaching `min`). */
export type StreakDay = { day: string; met: boolean };
export type StreakData = { streak: Streak; days: StreakDay[]; today: string };

export async function streakData(tenantId: string, col: RecordCol, cfg: StreakConfig, filters?: PageFilter[]): Promise<StreakData> {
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

/** A summary card's figure and, with `compare: "previous"` (and a period other than all), the previous period's. */
export type SummaryData = { value: number; previous: number | null };

export async function summaryData(tenantId: string, col: RecordCol, cfg: SummaryCardConfig & SummaryCompareConfig, filters?: PageFilter[]): Promise<SummaryData> {
  const compare = cfg.compare === "previous" && cfg.period !== "all";
  const [value, previous] = await Promise.all([summaryValue(tenantId, col, cfg, filters), compare ? summaryValue(tenantId, col, cfg, filters, -1) : Promise.resolve(null)]);
  return { value, previous };
}
