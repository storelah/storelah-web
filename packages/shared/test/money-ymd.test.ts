import assert from "node:assert/strict";
import { test } from "node:test";

import {
  addDays,
  dayIn,
  dayMonth,
  dayWord,
  daysBetween,
  monthName,
  monthShort,
  monthsTouching,
  nextMonth,
  onOrAfter,
  onOrBefore,
  yearOf,
} from "../src/money/ymd";

test("a day the month does not have falls on its last day", () => {
  assert.equal(dayIn(2027, 2, 31), "2027-02-28");
  assert.equal(dayIn(2028, 2, 31), "2028-02-29");
  assert.equal(dayIn(2027, 2, 30), "2027-02-28");
  assert.equal(dayIn(2027, 4, 31), "2027-04-30");
  assert.equal(dayIn(2027, 1, 31), "2027-01-31");
  assert.equal(dayIn(2026, 11, 25), "2026-11-25");
});

test('"last" is the month\'s last day', () => {
  assert.equal(dayIn(2027, 2, "last"), "2027-02-28");
  assert.equal(dayIn(2028, 2, "last"), "2028-02-29");
  assert.equal(dayIn(2027, 4, "last"), "2027-04-30");
  assert.equal(dayIn(2027, 12, "last"), "2027-12-31");
});

test("the same day next month keeps asking for the day, not for last month's result", () => {
  // 31 January, then 28 February, then back to 31 March.
  assert.equal(nextMonth("2027-01-31", 31), "2027-02-28");
  assert.equal(nextMonth("2027-02-28", 31), "2027-03-31");
  assert.equal(nextMonth("2027-02-28", "last"), "2027-03-31");
  assert.equal(nextMonth("2026-12-25", 25), "2027-01-25");
});

test("onOrAfter and onOrBefore find the nearest day of a month", () => {
  assert.equal(onOrAfter("2026-11-15", 20), "2026-11-20");
  assert.equal(onOrAfter("2026-11-20", 20), "2026-11-20");
  assert.equal(onOrAfter("2026-11-21", 20), "2026-12-20");
  assert.equal(onOrAfter("2027-03-01", 31), "2027-03-31");
  assert.equal(onOrAfter("2027-02-28", 31), "2027-02-28");
  assert.equal(onOrAfter("2026-12-26", 25), "2027-01-25");

  assert.equal(onOrBefore("2026-11-15", 25), "2026-10-25");
  assert.equal(onOrBefore("2026-11-25", 25), "2026-11-25");
  assert.equal(onOrBefore("2027-03-30", 31), "2027-02-28");
  assert.equal(onOrBefore("2027-01-10", 25), "2026-12-25");
  assert.equal(onOrBefore("2027-02-28", "last"), "2027-02-28");
});

test("days between dates cross months, years and a leap day", () => {
  assert.equal(addDays("2026-11-24", 1), "2026-11-25");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(daysBetween("2026-10-25", "2026-11-25"), 31);
  assert.equal(daysBetween("2026-11-25", "2026-10-25"), -31);
  assert.equal(daysBetween("2028-02-28", "2028-03-01"), 2);
  assert.equal(daysBetween("2026-11-15", "2026-11-15"), 0);
});

test("the calendar months a range touches, across a year", () => {
  assert.deepEqual(monthsTouching("2026-10-25", "2026-11-24"), [
    { year: 2026, month: 10 },
    { year: 2026, month: 11 },
  ]);
  assert.deepEqual(monthsTouching("2026-12-25", "2027-02-09"), [
    { year: 2026, month: 12 },
    { year: 2027, month: 1 },
    { year: 2027, month: 2 },
  ]);
  assert.deepEqual(monthsTouching("2026-11-01", "2026-11-30"), [{ year: 2026, month: 11 }]);
});

test("a date's words", () => {
  assert.equal(monthName("2026-07-27"), "July");
  assert.equal(monthShort("2026-07-27"), "Jul");
  assert.equal(dayMonth("2027-01-31"), "31 Jan");
  assert.equal(dayMonth("2026-11-05"), "5 Nov");
  assert.equal(yearOf("2027-01-31"), 2027);
});

test("a day of the month, as a person says it", () => {
  const words = [1, 2, 3, 4, 11, 12, 13, 20, 21, 22, 23, 30, 31].map(dayWord);
  assert.deepEqual(words, [
    "1st",
    "2nd",
    "3rd",
    "4th",
    "11th",
    "12th",
    "13th",
    "20th",
    "21st",
    "22nd",
    "23rd",
    "30th",
    "31st",
  ]);
  assert.equal(dayWord("last"), "Last day");
});
