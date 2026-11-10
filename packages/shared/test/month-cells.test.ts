import assert from "node:assert/strict";
import { test } from "node:test";

import { monthCells } from "../src/render/calendar";

test("a pay month's grid: whole weeks, Monday first, empty outside its own days", () => {
  // 25 October (a Sunday) to 24 November (a Tuesday): six empty cells before, five after.
  const cells = monthCells("2026-10-25", "2026-11-24");
  assert.equal(cells.length, 42);
  assert.deepEqual(cells.slice(0, 7), [null, null, null, null, null, null, "2026-10-25"]);
  assert.deepEqual(cells.slice(35), ["2026-11-23", "2026-11-24", null, null, null, null, null]);
  assert.equal(cells.filter(Boolean).length, 31);
});

test("a month's grid: the months either side leave their cells empty", () => {
  const nov = monthCells("2026-11-01", "2026-11-30");
  assert.equal(nov.length, 42);
  assert.equal(nov.indexOf("2026-11-01"), 6);
  assert.equal(nov.indexOf("2026-11-30"), 35);
  assert.equal(nov.filter((c) => c === null).length, 12);
  // February 2027 starts on a Monday and ends on a Sunday: four whole weeks, nothing empty.
  const feb = monthCells("2027-02-01", "2027-02-28");
  assert.equal(feb.length, 28);
  assert.equal(feb.filter((c) => c === null).length, 0);
});
