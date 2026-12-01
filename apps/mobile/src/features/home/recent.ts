// Home's Recently added (the Templates board's round 46, 53 and 61: recentAll, recentRow; its words are the shared
// day-first helper's, "To-do · 10 minutes ago" and "Due 20 Nov, 5 pm"): every app's newest rows in one list, newest
// added first. Each app says what it lists through its own `layout.home`, frozen at adoption: `recent` (its lists' rows
// with when each is due, To-do's) or `entries` (a table's rows with their value, Expenses'). A template that names
// either is listed with no change here. Pure, no React, so it is tested alone.
import type { ResponseOf } from "@storelah/shared/api/contracts";
import { agoWords, dueWords, OVERDUE } from "@storelah/shared/day-first";
import { formatValue } from "@storelah/shared/format";
import type { TableRow } from "@storelah/shared/records/component-data";
import { isYes } from "@storelah/shared/records/filters";

import { entryValue, homeEntries, homeRecent, type HomeEntries } from "./today";

type App = ResponseOf<"apps">["apps"][number];
type Table = App["collections"][number];

/** How many rows Home shows first, and how many more each time the list's end comes into view (round 53). */
export const RECENT_PAGE = 6;
export const RECENTLY_ADDED = "Recently added";
/** The list with no rows at all (board v103 `esBox`, rounds 75b and 77). */
export const NOTHING_YET = "Nothing added yet";

/** A table Recently added reads, and how its rows read: the title's field and what stands on the right. */
export type RecentSource = {
  app: App;
  table: Table;
  title: string;
  /** What stands at a row's right end, from its values. */
  rightOf: (data: Record<string, unknown>, today: string) => string;
};

const text = (v: unknown) => (typeof v === "string" && v ? v : null);

/**
 * What an app lists in Recently added, from its own `layout.home`: its `recent` lists (each row's value is when it's
 * due) or else its `entries` table (each row's value is its first filled value). None for an app that names neither.
 */
export function recentSources(app: App): RecentSource[] {
  const lists = homeRecent({ app });
  if (lists) {
    const { title, due, time, done } = lists.recent;
    return lists.lists.flatMap((key) =>
      app.collections
        .filter((c) => c.key === key)
        .map((table) => ({
          app,
          table,
          title,
          rightOf: (data: Record<string, unknown>, today: string) =>
            dueWords(
              { date: text(data[due]), time: time ? text(data[time]) : null, done: !!done && isYes(data[done]) },
              today,
            ),
        })),
    );
  }
  // A config may name only its table: the table's first text field is then the row's title, and it has no value.
  const entries: (Partial<HomeEntries> & Pick<HomeEntries, "table">) | null = homeEntries({ app });
  const table = entries ? app.collections.find((c) => c.key === entries.table) : undefined;
  if (!entries || !table) return [];
  const title = entries.title ?? table.fields.find((f) => f.type === "text")?.key ?? "";
  const { value: values = [] } = entries;
  return [{ app, table, title, rightOf: (data) => entryValue(table.fields, values, data) }];
}

/** One row of Recently added: its title, its value, its app's name and how long ago it was added. */
export type RecentRow = {
  id: string;
  appSlug: string;
  appName: string;
  /** The template its app was made from: its badge's colour (ui/AppBadge). */
  templateSlug: string | null;
  /** The key of the table it's in. */
  table: string;
  title: string;
  /** Its value at the right end: "RM 9.50", "Due today, 8 pm", "Overdue"; "" for none. */
  right: string;
  /** Its value says it's late ("Overdue"): drawn in the late ink. */
  late: boolean;
  /** How long ago it was added: "10 minutes ago", "Yesterday", "7 Nov". */
  ago: string;
};

/**
 * The sources' rows in one list, newest added first (a tie: the later entry first). `today` words each to-do's due
 * day, `now` how long ago each row was added. A table with `more` pages still unread holds back the rows of other
 * tables older than its own oldest read, so the list never skips a row it hasn't read yet.
 */
export function recentRows(
  reads: readonly { source: RecentSource; rows: readonly TableRow[]; more?: boolean }[],
  today: string,
  now: Date | number | string,
): RecentRow[] {
  const frontier = reads.reduce((edge, { rows, more }) => {
    const oldest = more ? rows.reduce((o, r) => (r.createdAt && r.createdAt < o ? r.createdAt : o), "\uffff") : "";
    return oldest === "\uffff" || oldest < edge ? edge : oldest;
  }, "");
  return reads
    .flatMap(({ source, rows }) => rows.map((row) => ({ source, row })))
    .filter(({ row }) => !frontier || (row.createdAt ?? "") >= frontier)
    .sort((a, b) => (b.row.createdAt ?? "").localeCompare(a.row.createdAt ?? "") || b.row.seq - a.row.seq)
    .map(({ source, row }) => {
      const field = source.table.fields.find((f) => f.key === source.title);
      const right = source.rightOf(row.data, today);
      return {
        id: row.id,
        appSlug: source.app.slug,
        appName: source.app.name,
        templateSlug: source.app.templateSlug ?? null,
        table: source.table.key,
        title: formatValue(row.data[source.title], field) || "Untitled",
        right,
        late: right === OVERDUE,
        ago: row.createdAt ? agoWords(row.createdAt, now) : "",
      };
    });
}

/** What VoiceOver reads for a row: its title, its value, its app and how long ago it was added. */
export const recentLabel = (row: RecentRow): string =>
  [row.title, row.right, row.appName, row.ago].filter(Boolean).join(", ");

/**
 * Recently added's search (board v92, rounds 69 and 70; every row since board v103): what a table of `appName` is read
 * with while `query` is typed. The server looks through every row of the table for the words, in the words Data shows
 * (`GET /api/collections/:id/rows?order=added&q=`); an app whose name holds the words has every row matching, so its
 * tables are read whole (undefined). Undefined too while the query is empty or only spaces.
 */
export function searchWords(appName: string, query: string): string | undefined {
  const q = query.trim();
  if (!q) return undefined;
  return appName.toLowerCase().includes(q.toLowerCase()) ? undefined : q;
}

/** What the search says when nothing matches: "No matches for “kopi”", as Data's search says it. */
export { noMatchesFor } from "@/features/app/data-empty";
