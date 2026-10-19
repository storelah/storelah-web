import assert from "node:assert/strict";
import { test } from "node:test";

import { bucketLabel, periodElapsed, periodRange, round2 } from "../src/records/shape";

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
