import assert from "node:assert/strict";
import { test } from "node:test";

import { bucketLabel, periodElapsed, periodRange, previousPeriodToDate, round2 } from "../src/records/shape";

test("periodRange cuts today, Monday weeks, months and years, and moves by offset", () => {
  const today = "2026-10-15"; // a Thursday
  assert.equal(periodRange("all", 0, today), null);
  assert.deepEqual(periodRange("today", -1, today), { from: "2026-10-14", to: "2026-10-15" });
  assert.deepEqual(periodRange("week", 0, today), { from: "2026-10-12", to: "2026-10-19" });
  assert.deepEqual(periodRange("week", -1, today), { from: "2026-10-05", to: "2026-10-12" });
  assert.deepEqual(periodRange("month", 0, today), { from: "2026-10-01", to: "2026-11-01" });
  assert.deepEqual(periodRange("month", -10, today), { from: "2025-12-01", to: "2026-01-01" });
  assert.deepEqual(periodRange("year", -1, today), { from: "2025-01-01", to: "2026-01-01" });
});

test("periodElapsed counts today as elapsed", () => {
  assert.equal(periodElapsed("week", "2026-10-12"), 1 / 7);
  assert.equal(periodElapsed("month", "2026-10-31"), 1);
  assert.equal(periodElapsed("today", "2026-10-12"), null);
  assert.equal(round2("1.005") >= 1, true);
  assert.equal(round2(null), 0);
});

test("bucketLabel: the empty bucket reads Not set, a real Other stays Other", () => {
  assert.equal(bucketLabel("(none)"), "Not set");
  assert.equal(bucketLabel("Food"), "Food");
  assert.equal(bucketLabel("Other"), "Other");
});

test("previousPeriodToDate cuts the previous period at the same point as today, not at its end", () => {
  // 19 Oct: the month so far is 1 to 19 Oct, so last month is 1 to 19 Sep, not all of September.
  assert.deepEqual(previousPeriodToDate("month", "2026-10-19"), { from: "2026-09-01", to: "2026-09-20" });
  assert.deepEqual(previousPeriodToDate("month", "2026-10-01"), { from: "2026-09-01", to: "2026-09-02" });
  // A shorter previous month ends at its own end: 31 Mar against all of February.
  assert.deepEqual(previousPeriodToDate("month", "2026-03-31"), { from: "2026-02-01", to: "2026-03-01" });
  // Thursday 15 Oct: Monday to Thursday of last week.
  assert.deepEqual(previousPeriodToDate("week", "2026-10-15"), { from: "2026-10-05", to: "2026-10-09" });
  assert.deepEqual(previousPeriodToDate("year", "2026-01-31"), { from: "2025-01-01", to: "2025-02-01" });
  assert.deepEqual(previousPeriodToDate("today", "2026-10-15"), { from: "2026-10-14", to: "2026-10-15" });
  assert.equal(previousPeriodToDate("all", "2026-10-15"), null);
});
