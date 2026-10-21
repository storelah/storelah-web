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
  /**
   * Set only on the phone: `done` was changed here (a tick or untick shown at once) and not read back from the server
   * yet, so the server's own state is the other one. The server never sends it.
   */
  ticked?: boolean;
};
/** One group's best value (a lift's heaviest weight) and the day it was reached. */
export type TopValue = { group: string; value: number; day: string };

export type WidgetData =
  | { kind: "total"; value: number; previous: number | null; range: DayRange; count: number }
  | { kind: "daily_bars"; days: DayBucket[] }
  | { kind: "group_share"; groups: SeriesPoint[]; total: number }
  | { kind: "entries"; rows: TableRow[]; total: number; related?: Record<string, number> }
  // `total`: how many are open in all (more than `items` holds past its cap); `any`: the table has any to-do at all,
  // open or done (an open_items read sends no done rows), so nothing open reads "All done", not "Nothing yet".
  | { kind: "open_items" | "item_board"; items: ItemRow[]; total: number; any: boolean }
  | { kind: "week_bars"; days: DayBucket[]; previous: number | null }
  | { kind: "week_days"; days: DayBucket[]; streak: Streak }
  // The last 52 weeks.
  | { kind: "heatmap"; days: DayBucket[] }
  | { kind: "top_values"; tops: TopValue[] };
