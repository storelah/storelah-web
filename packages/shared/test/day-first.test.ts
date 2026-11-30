/**
 * Home's words for a moment, the day first (src/day-first.ts, the Templates board's round 46b): when a row was added,
 * when a to-do is due, and the one phrase both are built from. TODAY is Sunday 15 Nov 2026 in the app's zone.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { addedWords, colonClock, dayFirst, dueWords, leadDayTime, ordinalDay, restyleWhen } from "../src/day-first";

const TODAY = "2026-11-15";
/** A moment on `day` at `hm`, Kuala Lumpur time. */
const at = (day: string, hm: string) => `${day}T${hm}:00+08:00`;
const NOW = at(TODAY, "13:00");

describe("the day first, then the time", () => {
  test("today, tomorrow, yesterday, last Friday, else the date with its ordinal", () => {
    assert.equal(dayFirst("Due", TODAY, TODAY, "8 pm"), "Due today, 8 pm");
    assert.equal(dayFirst("Due", "2026-11-16", TODAY, "8 pm"), "Due tomorrow, 8 pm");
    assert.equal(dayFirst("Added", "2026-11-14", TODAY, "9:15 pm"), "Added yesterday, 9:15 pm");
    assert.equal(dayFirst("Added", "2026-11-13", TODAY, "8:15 am"), "Added last Friday, 8:15 am");
    // Seven days back is still "last Sunday"; eight is a date.
    assert.equal(dayFirst("Added", "2026-11-08", TODAY), "Added last Sunday");
    assert.equal(dayFirst("Added", "2026-11-07", TODAY), "Added 7th Nov");
    // Ahead, past tomorrow: the date, never "next".
    assert.equal(dayFirst("Due", "2026-11-20", TODAY, "5 pm"), "Due 20th Nov, 5 pm");
    assert.equal(dayFirst("Due", "2027-01-07", TODAY), "Due 7th Jan");
  });

  test("ordinals, and a phrase with and without its time", () => {
    assert.deepEqual(
      [
        "2026-11-01",
        "2026-11-02",
        "2026-11-03",
        "2026-11-11",
        "2026-11-12",
        "2026-11-13",
        "2026-11-21",
        "2026-11-22",
      ].map(ordinalDay),
      ["1st Nov", "2nd Nov", "3rd Nov", "11th Nov", "12th Nov", "13th Nov", "21st Nov", "22nd Nov"],
    );
    assert.equal(leadDayTime("Due", "today"), "Due today");
    assert.equal(leadDayTime("Due", "today", "8 pm"), "Due today, 8 pm");
  });

  test("a time takes a colon, and no minutes on the hour", () => {
    assert.equal(colonClock("20:00"), "8 pm");
    assert.equal(colonClock("15:30"), "3:30 pm");
    assert.equal(colonClock("00:05"), "12:05 am");
    assert.equal(colonClock("12:00"), "12 pm");
    assert.equal(colonClock("soon"), "soon");
  });

  test("words written elsewhere take the same ordinal and colon, as the helpers above write them", () => {
    // The server's due words (notify/evaluate.ts dueWhen, format.ts clockTime).
    assert.equal(restyleWhen("13 Nov"), ordinalDay("2026-11-13"));
    assert.equal(restyleWhen("1 Dec"), "1st Dec");
    assert.equal(restyleWhen("22 Jan"), "22nd Jan");
    assert.equal(restyleWhen("3.30 pm"), colonClock("15:30"));
    assert.equal(restyleWhen("8 pm"), "8 pm");
    assert.equal(restyleWhen("12.05 am"), colonClock("00:05"));
    assert.equal(restyleWhen("12.30 pm"), colonClock("12:30"));
    assert.equal(restyleWhen("Tomorrow, 10.15 am"), "Tomorrow, 10:15 am");
    // Anything else as it is: no ordinal on an hour, nothing on words with no moment.
    assert.equal(restyleWhen("Today"), "Today");
    assert.equal(restyleWhen("Leaves today"), "Leaves today");
    assert.equal(restyleWhen("3:30 pm"), "3:30 pm");
  });
});

describe("when a row was added", () => {
  test("says the day in the app's zone, then the time with its minutes", () => {
    assert.equal(addedWords(at(TODAY, "12:40"), NOW), "Added today, 12:40 pm");
    assert.equal(addedWords(at("2026-11-14", "21:15"), NOW), "Added yesterday, 9:15 pm");
    assert.equal(addedWords(at("2026-11-13", "08:15"), NOW), "Added last Friday, 8:15 am");
    assert.equal(addedWords(at("2026-01-07", "08:15"), NOW), "Added 7th Jan, 8:15 am");
    // Late on the 14th in UTC is already the 15th in Kuala Lumpur.
    assert.equal(addedWords("2026-11-14T16:30:00Z", NOW), "Added today, 12:30 am");
    assert.equal(addedWords("not a time", NOW), "");
  });
});

describe("when a to-do is due", () => {
  test("today and tomorrow with their time, then the date before the time", () => {
    assert.equal(dueWords({ date: TODAY, time: "20:00" }, TODAY), "Due today, 8 pm");
    assert.equal(dueWords({ date: TODAY, time: null }, TODAY), "Due today");
    assert.equal(dueWords({ date: "2026-11-16", time: "20:00" }, TODAY), "Due tomorrow, 8 pm");
    assert.equal(dueWords({ date: "2026-11-16" }, TODAY), "Due tomorrow");
    assert.equal(dueWords({ date: "2026-11-20", time: "17:00" }, TODAY), "Due 20th Nov, 5 pm");
    assert.equal(dueWords({ date: "2026-11-20" }, TODAY), "Due 20th Nov");
  });

  test("overdue says the day alone; done says Done; no day says nothing", () => {
    assert.equal(dueWords({ date: "2026-11-13", time: "20:00" }, TODAY), "Overdue, 13th Nov");
    assert.equal(dueWords({ date: "2026-11-14" }, TODAY), "Overdue, 14th Nov");
    assert.equal(dueWords({ date: "2026-11-13", done: true }, TODAY), "Done");
    assert.equal(dueWords({ date: null }, TODAY), "");
    assert.equal(dueWords({ date: TODAY }, ""), "");
  });
});
