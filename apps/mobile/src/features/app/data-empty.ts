// What Data says with no rows (board v103 `esBox` in gridHtml and tdDataView, rounds 75b, 77 and 88), by the role a table
// plays in its app's config, never by the app's name: a list of to-dos says "No Work to-dos yet", any other table
// "Nothing in Spending yet". Nothing to add from it (round 88: the mic adds). A search that finds nothing says so with
// Clear search. Pure, tested alone.
import { listsOf } from "@storelah/shared/templates/data-view";

/** A table's empty state's title. */
export const dataEmpty = (config: unknown, col: { key: string; label: string }): string =>
  listsOf(config).includes(col.key) ? `No ${col.label} to-dos yet` : `Nothing in ${col.label} yet`;

/** What a search that finds nothing says: "No matches for “kopi”" (board v103 `esBox`). */
export const noMatchesFor = (query: string): string => `No matches for “${query.trim()}”`;
