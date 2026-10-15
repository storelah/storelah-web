import assert from "node:assert/strict";
import { test } from "node:test";

import { dayKey, dayLabel, groupByDay, timeOfDay } from "../src/logs/days";

test("dayKey and timeOfDay are Kuala Lumpur's, on both sides of UTC midnight", () => {
  assert.equal(dayKey("2026-10-14T15:59:00Z"), "2026-10-14");
  assert.equal(dayKey("2026-10-14T16:00:00Z"), "2026-10-15");
  assert.equal(dayKey(new Date("2026-10-15T00:30:00Z")), "2026-10-15");
  assert.equal(timeOfDay("2026-10-14T15:59:00Z"), "11:59 pm");
  assert.equal(timeOfDay("2026-10-14T16:05:00Z"), "12:05 am");
  assert.equal(timeOfDay("2026-10-15T04:41:00Z"), "12:41 pm");
});

test("groupByDay splits consecutive items at Kuala Lumpur's midnight", () => {
  const items = [
    { id: "a", at: "2026-10-14T16:10:00Z" }, // 00:10 on the 15th in KL
    { id: "b", at: "2026-10-14T16:00:00Z" }, // 00:00 on the 15th
    { id: "c", at: "2026-10-14T15:59:00Z" }, // 23:59 on the 14th
    { id: "d", at: "2026-10-14T01:00:00Z" },
  ];
  const groups = groupByDay(items, (i) => i.at);
  assert.deepEqual(
    groups.map((g) => [g.key, g.items.map((i) => i.id)]),
    [
      ["2026-10-15", ["a", "b"]],
      ["2026-10-14", ["c", "d"]],
    ],
  );
  assert.deepEqual(groupByDay([], () => ""), []);
});

test("dayLabel: Today, Yesterday, this year without the year, another year with it", () => {
  const now = new Date("2026-10-14T16:30:00Z"); // 00:30 on 15 Oct in KL
  assert.equal(dayLabel("2026-10-15", now), "Today");
  assert.equal(dayLabel("2026-10-14", now), "Yesterday");
  assert.equal(dayLabel("2026-10-02", now), "Fri, 2 Oct");
  assert.equal(dayLabel("2025-12-31", now), "Wed, 31 Dec 2025");
});
