// What Data says with no rows (board v103 `esBox` in gridHtml and tdDataView, rounds 75b and 77), by the role a table
// plays in its app's config, never by the app's name: a list of to-dos says "No Work to-dos yet" with "Add a to-do";
// a money engine's spending and money-in tables "Nothing in Spending yet" with "Add a spend" or "Add money in"; a locked
// table (changed only through Settings) the title alone; any other table with an add form offers that form's title. A
// search that finds nothing says so with Clear search. Pure, tested alone.
import { listsOf } from "@storelah/shared/templates/data-view";
import type { TableData } from "@storelah/shared/templates/spec";
import { TIMELINE_EMPTY } from "@storelah/shared/notify/timeline";

/** The action words of a money engine's tables (the board's "Add a spend", "Add money in"). */
export const MONEY_ADD = { spending: "Add a spend", moneyIn: "Add money in" } as const;

/** A table's empty state: its title, and the add pill's words when it has one. */
export type DataEmpty = { title: string; action: string | null };

const record = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

export function dataEmpty(
  config: unknown,
  col: { key: string; label: string; writePolicy?: string },
  data: TableData | undefined,
): DataEmpty {
  if (listsOf(config).includes(col.key)) return { title: `No ${col.label} to-dos yet`, action: TIMELINE_EMPTY.add };
  const title = `Nothing in ${col.label} yet`;
  if (col.writePolicy === "locked" || !data?.add) return { title, action: null };
  const tables = record(record(record(config)?.engine)?.tables);
  if (tables?.spending === col.key) return { title, action: MONEY_ADD.spending };
  if (tables?.moneyIn === col.key) return { title, action: MONEY_ADD.moneyIn };
  return { title, action: data.add.title };
}

/** What a search that finds nothing says: "No matches for “kopi”" (board v103 `esBox`). */
export const noMatchesFor = (query: string): string => `No matches for “${query.trim()}”`;
