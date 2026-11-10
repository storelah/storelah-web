import assert from "node:assert/strict";
import { test } from "node:test";

import { dueSaid, type DueCount } from "../src/render/due-sentence";

/** To-do's sets: what's overdue, then today, tomorrow and the rest of this week, of which the first with any is said. */
const sets = (overdue: number, today: number, tomorrow: number, week: number): DueCount[] => [
  { key: "overdue", left: overdue },
  { key: "today", left: today, soon: true },
  { key: "tomorrow", left: tomorrow, soon: true },
  { key: "week", left: week, soon: true },
];

test("the summary says what's overdue, then the first of today, tomorrow and this week with any left", () => {
  assert.deepEqual(dueSaid(sets(1, 4, 2, 3), null, 16), { empty: false, said: ["overdue", "today"], caughtUp: false });
  assert.deepEqual(dueSaid(sets(1, 0, 2, 3), null, 16), { empty: false, said: ["overdue", "tomorrow"], caughtUp: false });
  assert.deepEqual(dueSaid(sets(1, 0, 0, 3), null, 16), { empty: false, said: ["overdue", "week"], caughtUp: false });
  assert.deepEqual(dueSaid(sets(0, 4, 2, 3), null, 16), { empty: false, said: ["today"], caughtUp: false });
});

test("nothing left this week is said as caught up, after what's overdue or alone", () => {
  assert.deepEqual(dueSaid(sets(1, 0, 0, 0), null, 5), { empty: false, said: ["overdue"], caughtUp: true });
  assert.deepEqual(dueSaid(sets(0, 0, 0, 0), null, 5), { empty: false, said: [], caughtUp: true });
});

test("with nothing overdue and nothing ahead at all, the summary is where to start", () => {
  assert.deepEqual(dueSaid(sets(0, 0, 0, 0), null, 0), { empty: true });
  // Without a count of what's ahead, the sets' own counts stand for it.
  assert.deepEqual(dueSaid(sets(0, 0, 0, 0), null), { empty: true });
  assert.deepEqual(dueSaid(sets(0, 0, 0, 2), null), { empty: false, said: ["week"], caughtUp: false });
});

test("a set shown keeps its button at none, and stays the one said", () => {
  // Today's last ticked while it shows: "none due today", not tomorrow's.
  assert.deepEqual(dueSaid(sets(1, 0, 2, 3), "today", 5), { empty: false, said: ["overdue", "today"], caughtUp: false });
  // The overdue set shown with none left: "no overdue items", and the first soon set with any.
  assert.deepEqual(dueSaid(sets(0, 4, 2, 3), "overdue", 9), { empty: false, said: ["overdue", "today"], caughtUp: false });
  assert.deepEqual(dueSaid(sets(0, 0, 0, 0), "overdue", 0), { empty: false, said: ["overdue"], caughtUp: true });
  assert.deepEqual(dueSaid(sets(0, 0, 0, 0), "week", 0), { empty: false, said: ["week"], caughtUp: false });
});

test("sets with none marked soon are each said when any are left, as revision 2's summary has them", () => {
  const old: DueCount[] = [
    { key: "overdue", left: 1 },
    { key: "upcoming", left: 16 },
  ];
  assert.deepEqual(dueSaid(old, null), { empty: false, said: ["overdue", "upcoming"], caughtUp: false });
  assert.deepEqual(dueSaid([{ key: "overdue", left: 0 }, { key: "upcoming", left: 3 }], null), { empty: false, said: ["upcoming"], caughtUp: false });
  assert.deepEqual(dueSaid([{ key: "overdue", left: 0 }, { key: "upcoming", left: 0 }], null), { empty: true });
});
