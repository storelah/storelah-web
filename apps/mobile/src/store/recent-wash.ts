// Rows washed as they land (board v92, round 69): a capture tossed into its poster on Home's Shelf marks its entries
// here as the chip lands, and Recently added gives each one's row the wash a new row gets (RecentlyAdded.tsx RecentLine)
// once, when it shows. A row that shows up longer than WASH_WINDOW_MS after its mark (its read came late) is not washed.
import { create } from "zustand";

/** How long after its landing a row still takes the wash when it first shows. */
export const WASH_WINDOW_MS = 10_000;

type Wash = {
  /** Record id → when it landed (ms). */
  marked: Readonly<Record<string, number>>;
  mark: (ids: readonly string[], at: number) => void;
  /** Its row has been washed. */
  done: (id: string) => void;
};

export const useRecentWash = create<Wash>()((set) => ({
  marked: {},
  mark: (ids, at) =>
    set((s) => {
      if (!ids.length) return s;
      const marked: Record<string, number> = {};
      // Old marks go as new ones come, so the map never grows past a few entries.
      for (const [id, t] of Object.entries(s.marked)) if (at - t <= WASH_WINDOW_MS) marked[id] = t;
      for (const id of ids) marked[id] = at;
      return { marked };
    }),
  done: (id) =>
    set((s) => {
      if (!(id in s.marked)) return s;
      const marked = { ...s.marked };
      delete marked[id];
      return { marked };
    }),
}));

/** Marks the entries of a capture that just landed in its poster. */
export const washRows = (ids: readonly string[]) => useRecentWash.getState().mark(ids, Date.now());

/** When the row of entry `id` landed, while it is still to be washed; else null. */
export function washAt(marked: Readonly<Record<string, number>>, id: string, now: number): number | null {
  const at = marked[id];
  return at != null && now - at <= WASH_WINDOW_MS ? at : null;
}
