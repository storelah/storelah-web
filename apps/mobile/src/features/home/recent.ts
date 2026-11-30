// Home's Recently added (the Templates board's round 46: recentAll, recentRow; its words are the shared day-first
// helper's, "Added today, 12:40 pm" and "Due 20th Nov, 5 pm"): every app's newest
// rows in one list, newest added first. Each app says what it lists through its own `layout.home`, frozen at adoption:
// `recent` (its lists' rows with when each is due, To-do's) or `entries` (a table's rows with their value, Expenses').
// A template that names either is listed with no change here; its badge takes its poster's colours (ui/tokens lookOf).
// Pure, no React, so it is tested alone.
import type { ResponseOf } from "@storelah/shared/api/contracts";
import { addedWords, dueWords } from "@storelah/shared/day-first";
import { formatValue } from "@storelah/shared/format";
import type { TableRow } from "@storelah/shared/records/component-data";
import { isYes } from "@storelah/shared/records/filters";

import { entryValue, homeEntries, homeRecent, type HomeEntries } from "./today";

type App = ResponseOf<"apps">["apps"][number];
type Table = App["collections"][number];

/** How many rows Home shows, and how many the full list does (`poc.html` recentHome, SHEETS["recent-all"]). */
export const RECENT_ON_HOME = 6;
export const RECENT_IN_SHEET = 60;
export const RECENTLY_ADDED = "Recently added";
export const NOTHING_YET = "Nothing yet";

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

/** One row of Recently added: its app (for the badge), its title, its value and when it was added. */
export type RecentRow = {
  id: string;
  appSlug: string;
  appName: string;
  templateSlug: string | null | undefined;
  /** The key of the table it's in. */
  table: string;
  title: string;
  /** Its value at the right end: "RM 9.50", "Due today, 8 pm"; "" for none. */
  right: string;
  added: string;
};

/**
 * The sources' rows in one list, newest added first (a tie: the later entry first). `today` words each to-do's due
 * day, `now` when each row was added.
 */
export function recentRows(
  reads: readonly { source: RecentSource; rows: readonly TableRow[] }[],
  today: string,
  now: Date | number | string,
): RecentRow[] {
  return reads
    .flatMap(({ source, rows }) => rows.map((row) => ({ source, row })))
    .sort((a, b) => (b.row.createdAt ?? "").localeCompare(a.row.createdAt ?? "") || b.row.seq - a.row.seq)
    .map(({ source, row }) => {
      const field = source.table.fields.find((f) => f.key === source.title);
      return {
        id: row.id,
        appSlug: source.app.slug,
        appName: source.app.name,
        templateSlug: source.app.templateSlug,
        table: source.table.key,
        title: formatValue(row.data[source.title], field) || "Untitled",
        right: source.rightOf(row.data, today),
        added: row.createdAt ? addedWords(row.createdAt, now) : "",
      };
    });
}

/** What VoiceOver reads for a row: its app, its title, its value and when it was added. */
export const recentLabel = (row: RecentRow): string =>
  [row.appName, row.title, row.right, row.added].filter(Boolean).join(", ");
