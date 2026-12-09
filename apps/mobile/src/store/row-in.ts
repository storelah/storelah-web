// Rows that just came in (`poc.html` round 94, spotIn: no colour flash). A save marks its rows here, and in each place a
// marked row first shows within ROW_IN_WINDOW_MS (Data's tables, Recently added) it plays once there (ui/RowIn.tsx), so
// one place drawn behind another (Home under the app's page) never spends it for the other: a new row opens into place
// (a hand add on Data, a capture tossed into its poster on Home's Shelf), a row a Settings change touched rises in,
// found on its table. Only in memory; the rows keep no colour.
import { create } from "zustand";

/** How a row comes in: a new one opens into place (`r94RowIn`), one found rises in (`r94Find`). */
export type RowInHow = "open" | "rise";

export type RowInMark = { at: number; how: RowInHow };

/** Where a row is drawn: each place plays a mark once. */
export type RowInPlace = "data" | "recent";

type Marked = RowInMark & { spent: readonly RowInPlace[] };

/** How long after its save a row still comes in when it first shows (its read can come a moment later). */
export const ROW_IN_WINDOW_MS = 10_000;

const PLACES: readonly RowInPlace[] = ["data", "recent"];

type Marks = {
  /** Record id → when it was saved (ms), how it comes in, and the places its row has come in. */
  marked: Readonly<Record<string, Marked>>;
  mark: (ids: readonly string[], at: number, how: RowInHow) => void;
  /** Its row has come in at `place`; once every place has played it, the mark goes. */
  done: (id: string, place: RowInPlace) => void;
};

export const useRowIn = create<Marks>()((set) => ({
  marked: {},
  mark: (ids, at, how) =>
    set((s) => {
      if (!ids.length) return s;
      const marked: Record<string, Marked> = {};
      // Old marks go as new ones come, so the map never grows past a few entries.
      for (const [id, m] of Object.entries(s.marked)) if (at - m.at <= ROW_IN_WINDOW_MS) marked[id] = m;
      for (const id of ids) marked[id] = { at, how, spent: [] };
      return { marked };
    }),
  done: (id, place) =>
    set((s) => {
      const m = s.marked[id];
      if (!m || m.spent.includes(place)) return s;
      const marked = { ...s.marked };
      const spent = [...m.spent, place];
      if (PLACES.every((p) => spent.includes(p))) delete marked[id];
      else marked[id] = { ...m, spent };
      return { marked };
    }),
}));

/** New rows, just saved: each opens into place where it first shows. */
export const openRows = (ids: readonly string[]) => useRowIn.getState().mark(ids, Date.now(), "open");

/** Rows a change touched: each rises in where it first shows (Data's save back on its row). */
export const findRows = (ids: readonly string[]) => useRowIn.getState().mark(ids, Date.now(), "rise");

/** The mark of entry `id` while it is still to come in at `place`; else null. */
export function rowInOf(
  marked: Readonly<Record<string, Marked>>,
  id: string,
  place: RowInPlace,
  now: number,
): RowInMark | null {
  const m = marked[id];
  return m && !m.spent.includes(place) && now - m.at <= ROW_IN_WINDOW_MS ? m : null;
}

/** The mark of entry `id`'s row while it is still to come in at `place`; else null. */
export const useRowInMark = (id: string, place: RowInPlace) =>
  useRowIn((s) => rowInOf(s.marked, id, place, Date.now()));
