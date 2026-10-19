/**
 * The pure half of the record reads: the periods and the bounds that the SQL loaders (src/lib/records.ts,
 * src/lib/metrics-data.ts) and the in-memory preview loaders (src/lib/templates/preview-data.ts) share, so a template
 * preview cuts its buckets, series and lists exactly where the real app does. No database, no clock of its own
 * beyond the `today` default.
 */
import { addLocalDays, localToday } from "../format";
import type { Period } from "../registry/vocab";

/** A span of whole local days, half-open: `from` is the first day, `to` the day after the last. Both YYYY-MM-DD. */
export type DayRange = { from: string; to: string };

/**
 * A calendar period in the app time zone, as a DayRange. `offset` moves it whole periods: 0 is the current one,
 * -1 the one before (last week, last month), for "vs previous period". Null for "all".
 */
export function periodRange(period: Period, offset = 0, today = localToday()): DayRange | null {
  if (period === "all") return null;
  if (period === "today") {
    const from = addLocalDays(today, offset);
    return { from, to: addLocalDays(from, 1) };
  }
  if (period === "week") {
    const monday = addLocalDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
    const from = addLocalDays(monday, 7 * offset);
    return { from, to: addLocalDays(from, 7) };
  }
  const [y, m] = today.split("-").map(Number);
  const first = (year: number, month0: number) => new Date(Date.UTC(year, month0, 1)).toISOString().slice(0, 10);
  if (period === "month") return { from: first(y, m - 1 + offset), to: first(y, m + offset) };
  return { from: first(y + offset, 0), to: first(y + offset + 1, 0) };
}

const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;

/**
 * How far through the current period today is, 0..1, counting today as elapsed: the share of the target a goal that
 * grows evenly should have reached by now. Monday of a week is 1/7. Null for "today" and "all" (no pace within a day).
 */
export function periodElapsed(period: Period, today = localToday()): number | null {
  if (period === "today" || period === "all") return null;
  const range = periodRange(period, 0, today);
  if (!range) return null;
  const total = dayNumber(range.to) - dayNumber(range.from);
  const done = dayNumber(today) - dayNumber(range.from) + 1;
  return total > 0 ? Math.min(Math.max(done / total, 0), 1) : null;
}

/** Rounded to cents, as every loader returns its figures. */
export const round2 = (v: unknown) => Math.round(Number(v ?? 0) * 100) / 100;

/** Most recent date buckets kept, and most value buckets kept. Keeps the payload and the drawing bounded. */
export const MAX_DATE_BUCKETS = 90;
export const MAX_VALUE_BUCKETS = 50;

/** Most series a grouped chart draws; the smaller ones are summed into one "Other" series. */
export const MAX_SERIES = 6;
/** The key of the rolled-up series. Not a valid field value key (it has parentheses), so it never collides. */
export const OTHER_SERIES = "(other)";

/** The bucket the reads group entries without a value under (a chart's category, a kanban column's key). */
export const NONE_BUCKET = "(none)";
/**
 * How a grouping names that bucket on screen: "Not set", never "(none)". Not "Other": a select may have a real "Other"
 * choice, and grouped charts roll their smallest series into "Other" (OTHER_SERIES).
 */
export const NONE_LABEL = "Not set";
/** A grouping's label as shown (charts, kanban columns, leaderboards): the empty bucket reads "Not set". */
export const bucketLabel = (label: string): string => (label === NONE_BUCKET ? NONE_LABEL : label);

/** A table's first page, and the most a page may hold. */
export const PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 100;

/** Longest span dayBuckets and streakDays read: a year and a bit, so a year heatmap fits with room to align weeks. */
export const MAX_DAY_SPAN = 400;

/** Most rows upcomingRows returns, and most cards per column groupedRows returns. */
export const MAX_UPCOMING = 20;
export const MAX_PER_GROUP = 10;
/** Most columns groupedRows returns. */
export const MAX_GROUPS = 12;

/**
 * Most of today's entries a collection summary carries: the most rows Home's Today card ever has room for (it lists
 * as many as fit under the app's sheet, apps/mobile features/home/layout.ts).
 */
export const TODAY_ROWS = 8;

/** Most rows a custom view lists. */
export const MAX_CUSTOM_ROWS = 24;

/** Days in the dot strip under a streak. */
export const STREAK_STRIP_DAYS = 14;
