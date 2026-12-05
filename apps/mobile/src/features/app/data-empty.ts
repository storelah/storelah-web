// What Data says with no rows (board v103 `esBox` in gridHtml and tdDataView, rounds 75b, 77 and 88), by the table it
// shows, never by the app's name: "Nothing in Work yet", "Nothing in Spending yet" (round 93, board v120 tdDataView:
// one pattern for a list never filled). Nothing to add from it (round 88: the mic adds). A search that finds nothing
// says so with Clear search. Pure, tested alone.

/** A table's empty state's title. */
export const dataEmpty = (col: { label: string }): string => `Nothing in ${col.label} yet`;

/** What a search that finds nothing says: "No matches for “kopi”" (board v103 `esBox`). */
export const noMatchesFor = (query: string): string => `No matches for “${query.trim()}”`;
