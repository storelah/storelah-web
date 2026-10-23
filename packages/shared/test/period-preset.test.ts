import assert from "node:assert/strict";
import { test } from "node:test";

import { isDay, resolvePeriod } from "../src/records/period-preset";

test("periods resolve to whole days in Asia/Kuala_Lumpur", () => {
  const today = "2026-10-22";
  const r = (p: Parameters<typeof resolvePeriod>[0]) => {
    const x = resolvePeriod(p, today);
    assert.ok(!("error" in x));
    return x.resolved;
  };
  assert.deepEqual([r("today").from, r("today").to], ["2026-10-22", "2026-10-22"]);
  assert.deepEqual([r("yesterday").from, r("yesterday").to], ["2026-10-21", "2026-10-21"]);
  assert.deepEqual([r("this_week").from, r("this_week").to], ["2026-10-19", "2026-10-25"]);
  assert.deepEqual([r("last_7_days").from, r("last_7_days").to], ["2026-10-16", "2026-10-22"]);
  assert.deepEqual([r("this_month").from, r("this_month").to], ["2026-10-01", "2026-10-31"]);
  assert.deepEqual(
    [r({ from: "2026-01-01", to: "2026-01-31" }).from, r({ from: "2026-01-01", to: "2026-01-31" }).to],
    ["2026-01-01", "2026-01-31"],
  );
  assert.equal(r("all").from, null);
  assert.equal(r("today").time_zone, "Asia/Kuala_Lumpur");
  assert.ok("error" in resolvePeriod({ from: "2026-02-01", to: "2026-01-01" }, today));
  // Date.parse rolls 30 February over to 2 March; a period must be real days.
  const feb30 = resolvePeriod({ from: "2026-02-30", to: "2026-03-01" }, today);
  assert.ok("error" in feb30 && /"2026-02-30" is not a real day/.test(feb30.error), JSON.stringify(feb30));
  assert.ok(
    !("error" in resolvePeriod({ from: "2028-02-29", to: "2028-03-01" }, today)),
    "29 February in a leap year is real",
  );
  assert.ok(
    "error" in resolvePeriod({ from: "2026-13-01", to: "2026-13-02" }, today),
    "month 13 is an error, not a throw",
  );
  assert.ok("error" in resolvePeriod("fortnight" as never, today));
});

test("isDay accepts only days that exist", () => {
  for (const d of ["2026-01-31", "2028-02-29", "2026-12-31"]) assert.ok(isDay(d), d);
  for (const d of ["2026-02-29", "2026-02-30", "2026-04-31", "2026-13-01", "2026-00-10", "2026-1-01", "26-01-01", ""])
    assert.ok(!isDay(d), d);
});

test("a period ending after 9998-12-31 is refused with the reason, not a broken range", () => {
  const far = resolvePeriod({ from: "2026-01-01", to: "9999-12-31" }, "2026-10-22");
  assert.ok("error" in far && /9998-12-31 at the latest/.test(far.error), JSON.stringify(far));
  const last = resolvePeriod({ from: "2026-01-01", to: "9998-12-31" }, "2026-10-22");
  assert.ok(!("error" in last) && last.range?.to === "9999-01-01");
});
