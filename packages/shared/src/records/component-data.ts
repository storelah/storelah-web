// What a component's data read returns (src/lib/records.ts, src/lib/metrics-data.ts, the renderer views' `load`), and
// the bodies of GET /api/apps/[slug]/data and GET /api/components/[id]/data that carry it. Types only: the queries stay
// on the server. Every day is a local YYYY-MM-DD string in the app time zone.
import type { PendingEntry } from "../domain/dto";
import type { PageFilter } from "./filters";
import type { WidgetData } from "../widgets/data";
import type { DayRange } from "./shape";

/**
 * Order of value buckets (date buckets are always by date, newest kept):
 *  - "label" (default): alphabetical by the stored value;
 *  - "value_desc": largest first, so `limit` keeps the top N (a leaderboard);
 *  - "choice": the select field's choice order (a funnel's stages), values that are no longer a choice last.
 */
export type SeriesOrder = "label" | "value_desc" | "choice";
export type SeriesPoint = { label: string; value: number };

export type GroupedSeries = {
  /** The buckets along x, in drawing order (oldest date first; value buckets by `order`). */
  labels: string[];
  /** One entry per series, values aligned with `labels` (0 where a bucket has none). Choice order when the series
   *  field has choices, else largest first; "Other" is always last. `key` is the stored value, `label` its choice label. */
  series: { key: string; label: string; values: number[] }[];
};

/** `createdAt` (ISO) is when the entry was saved, `updatedAt` when a value was last edited; table pages carry them, other reads may not. */
export type TableRow = {
  id: string;
  seq: number;
  data: Record<string, unknown>;
  source: string;
  createdAt?: string;
  updatedAt?: string;
};
/** `nextCursor` is opaque to the client. */
export type TablePage = { rows: TableRow[]; nextCursor: string | null };

/** `value` is what a heatmap shades by: the count, or the day's total of the heat field. */
export type CalendarDay = { day: string; count: number; value: number; titles: unknown[] };
export type DayBucket = { day: string; count: number; value: number };
export type WeekdayHourBucket = { weekday: number; hour: number; count: number; value: number };

export type Streak = {
  /** Consecutive days up to today, or up to yesterday when today has nothing yet (the streak is still alive). */
  current: number;
  /** Longest run in the window. */
  best: number;
  /** Last day that counted (YYYY-MM-DD), or null. */
  lastDay: string | null;
};

export type UpcomingRow = {
  id: string;
  /** The title field's raw value (format with formatValue and the field). */
  title: unknown;
  /** Local day (YYYY-MM-DD) and, for a datetime field, local time (HH:MM). */
  date: string;
  time: string | null;
  /** The status field's stored value (a choice value), or null. */
  status: string | null;
  /** Dated before today (local). */
  overdue: boolean;
  /** How many entries the card's window holds in all, not just the ones returned (the same on every row). */
  total: number;
};

export type RowGroup = {
  /** The stored value (a choice value, "true"/"false" for a boolean), or null for entries without one. */
  value: string | null;
  label: string;
  /** Every entry in the group, not just the ones returned. */
  count: number;
  rows: { id: string; seq: number; data: Record<string, unknown> }[];
};

export type CustomResult =
  | { kind: "value"; value: number }
  | { kind: "series"; points: { label: string; value: number }[] }
  | { kind: "rows"; rows: Record<string, unknown>[] };

export type GoalData = { value: number; pace: number | null };
/** One day of a streak's strip: whether it counted (an entry, or the day's total reaching `min`). */
export type StreakDay = { day: string; met: boolean };
export type StreakData = { streak: Streak; days: StreakDay[]; today: string };
/** A summary card's figure and, with `compare: "previous"` (and a period other than all), the previous period's up to the same point (previousPeriodToDate: 1 to 19 Sep on 19 Oct). */
export type SummaryData = { value: number; previous: number | null };

/** An entry as a `blocks` card's rows and days reads give it: its id, to open or tick it, and its values. */
export type BlockRow = { id: string; data: Record<string, unknown> };

/**
 * One read of a `blocks` card. A series carries `.count` and `.sum` over all its groups, not just the 24 it returns. A
 * days read gives each day that has entries, first day first, with how many it has and the first of them.
 */
export type BlockReadResult =
  | { kind: "value"; value: number }
  | { kind: "series"; points: SeriesPoint[]; count: number; sum: number }
  /** `count`: how many match, beyond the rows sent (none from a server before it was sent). */
  | { kind: "rows"; rows: BlockRow[]; count?: number }
  | { kind: "days"; days: { day: string; count: number; rows: BlockRow[] }[] };

/** One page of a `blocks` card's pager: what the page is (`key`, `from`, `to`, `name`, plus an engine's own figures) and its reads. */
export type BlocksPage = {
  page: { key: number | string; from: string; to: string; name: string; [value: string]: unknown };
  reads: Record<string, BlockReadResult>;
};

/**
 * A `blocks` card's data (docs/architecture/template-foundation.md section 3, "The data route"): its engine values for
 * today, its reads, and the pages around the current one by key, with the window it may page through. Money is in
 * ringgit.
 */
export type BlocksData = {
  now?: Record<string, unknown>;
  reads: Record<string, BlockReadResult>;
  pages?: Record<string, BlocksPage>;
  window?: { first: number | string; current: number | string; last: number | string };
};

/** What each component type's read returns (the renderer views' `load`); a form draws without data. */
export type ComponentDataByType = {
  form: null;
  // `pending` is left out under page filters (the entries being filled in cannot be checked against them yet).
  table: { initial: TablePage; total: number; pending?: PendingEntry[] };
  chart: { series: SeriesPoint[]; grouped?: GroupedSeries };
  summary_card: SummaryData;
  calendar: CalendarDay[];
  funnel: SeriesPoint[];
  heatmap: { days: DayBucket[]; cells: WeekdayHourBucket[] };
  burndown: { range: DayRange; days: DayBucket[] };
  goal: GoalData;
  streak: StreakData;
  leaderboard: SeriesPoint[];
  upcoming: (UpcomingRow & { subtitle?: unknown })[];
  kanban: { groups: RowGroup[]; sums?: Record<string, number> };
  filter_chips: { choices: { value: string; label: string }[]; counts?: Record<string, number> };
  custom: Record<string, CustomResult>;
  widget: WidgetData;
  blocks: BlocksData;
};
export type ComponentData = ComponentDataByType[keyof ComponentDataByType];

/** One component's data, or why it cannot be drawn (the renderer's Problem text: invalid config, no renderer, unknown
 *  collection). */
export type ComponentDataResult<T = ComponentData> = { ok: true; data: T } | { ok: false; error: string };

/** GET /api/apps/[slug]/data?f=…: every component of the overview at once, keyed by component id. */
export type OverviewData = { components: Record<string, ComponentDataResult>; today: string; filters: PageFilter[] };

/** GET /api/components/[id]/data?f=…: one component's data. */
export type SingleComponentData<K extends keyof ComponentDataByType = keyof ComponentDataByType> = {
  [T in K]: { type: T; version: number; data: ComponentDataByType[T]; today: string; filters: PageFilter[] };
}[K];
