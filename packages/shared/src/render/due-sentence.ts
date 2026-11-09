/**
 * Which of To-do's sets its summary says (`poc.html` tdSummary): "You have 1 overdue item and 4 due today." Each set
 * not marked `soon` (Overdue) is said when any of it is left; of the `soon` sets (Today, Tomorrow, This week), only the
 * first with any left. A set shown in the week's fold is said whatever it holds, so its button stays to close it ("none
 * due today"). With `soon` sets and none of them said, the summary says it's caught up for the week. With nothing said
 * and nothing ahead at all (`ahead`, else what the `soon` sets hold), it says where to start instead. Pure, so the
 * phone's summary and its tests agree.
 */

/** A set as the summary counts it: its key, how many of it are still to do, and whether it is one of the soon sets. */
export type DueCount = { key: string; left: number; soon?: boolean };

/** Where to start (`empty`), or the sets said, in order, and whether the week is caught up after them. */
export type DueSaid = { empty: true } | { empty: false; said: string[]; caughtUp: boolean };

export function dueSaid(sets: readonly DueCount[], shown: string | null, ahead?: number): DueSaid {
  const soon = sets.filter((s) => s.soon);
  const firsts = sets.filter((s) => !s.soon && (s.left > 0 || s.key === shown));
  const next = soon.find((s) => s.key === shown) ?? soon.find((s) => s.left > 0);
  const anyAhead = (ahead ?? soon.reduce((n, s) => n + s.left, 0)) > 0;
  if (firsts.length === 0 && !next && !shown && !anyAhead) return { empty: true };
  return { empty: false, said: [...firsts, ...(next ? [next] : [])].map((s) => s.key), caughtUp: soon.length > 0 && !next };
}
