// What a widget's data read returns (the web view's `load`, src/lib/widget-data.ts; the template previews compute the
// same in memory), one shape per kind. It does not depend on the surface: Home and the app page draw the same data,
// ./surface.ts decides how much of it each shows. Every day is a local YYYY-MM-DD string in the app time zone.
import type { DayBucket, SeriesPoint, Streak, TableRow } from "../records/component-data";
import type { DayRange } from "../records/shape";

/** One to-do: its title field's raw value, due day and time (null when it has none), and whether and when it was done. */
export type ItemRow = {
  id: string;
  title: unknown;
  due: string | null;
  time: string | null;
  done: boolean;
  doneAt: string | null;
  /** When the entry was added (its saved time, ISO): how long a to-do has waited. */
  added?: string | null;
  /**
   * Set only on the phone: `done` was changed here (a tick or untick shown at once) and not read back from the server
   * yet, so the server's own state is the other one. The server never sends it.
   */
  ticked?: boolean;
};
/** One group's best value (a lift's heaviest weight) and the day it was reached. */
export type TopValue = { group: string; value: number; day: string };

/**
 * One group of a group_share read: its label (a select's choice label, a text as last written), its figure, and, as
 * the server always sends them, how many entries it holds and the local day of its latest one up to today.
 */
export type GroupPoint = SeriesPoint & { count?: number; last?: string | null };

/** One week of a progress line: its Monday, the week's figure and the detail beside a max ("× 8"), null for none. */
export type ProgressPoint = { week: string; value: number; detail: number | null };
/** One group's line (a lift's heaviest set each week): how many entries it holds over the span, its weeks oldest first. */
export type ProgressLine = { group: string; count: number; points: ProgressPoint[] };

export type WidgetData =
  | { kind: "total"; value: number; previous: number | null; range: DayRange; count: number }
  | { kind: "daily_bars"; days: DayBucket[] }
  | { kind: "group_share"; groups: GroupPoint[]; total: number }
  | { kind: "entries"; rows: TableRow[]; total: number; related?: Record<string, number> }
  // `total`: how many are open in all (more than `items` holds past its cap); `any`: the table has any to-do at all,
  // open or done (an open_items read sends no done rows), so nothing open reads "All done", not "Nothing yet".
  | { kind: "open_items" | "item_board"; items: ItemRow[]; total: number; any: boolean }
  | { kind: "week_bars"; days: DayBucket[]; previous: number | null }
  // `weeks`, with status week_streak: weeks in a row (Monday to Sunday) that reached `goal` days with an entry, counted
  // as `streak` counts days (current runs to this week, or to last week while this one can still make it; lastDay is
  // the Monday of the latest week that did).
  | { kind: "week_days"; days: DayBucket[]; streak: Streak; weeks?: Streak }
  // The last 52 weeks.
  | { kind: "heatmap"; days: DayBucket[] }
  | { kind: "top_values"; tops: TopValue[] }
  // The groups with the most entries over the weeks drawn (at most 5), most first.
  | { kind: "progress"; lines: ProgressLine[] }
  // How many days of the period so far had an entry (the visits a membership is divided by).
  | { kind: "cost_per_use"; used: number };
