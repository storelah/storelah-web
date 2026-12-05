/**
 * Home's words for a moment (src/day-first.ts, the Templates board's rounds 46b, 53 and 61): how long ago a row was
 * added, when a to-do is due, and the one phrase both are built from. TODAY is Sunday 15 Nov 2026 in the app's zone.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { agoWords, colonClock, dayFirst, dueWords, leadDayTime, OVERDUE, restyleWhen } from "../src/day-first";

const TODAY = "2026-11-15";
/** A moment on `day` at `hm`, Kuala Lumpur time. */
const at = (day: string, hm: string) => `${day}T${hm}:00+08:00`;
const NOW = at(TODAY, "13:00");

describe("the day first, then the time", () => {
  test("today, tomorrow, yesterday, last Friday, else the date with no ordinal", () => {
    assert.equal(dayFirst("Due", TODAY, TODAY, "8 pm"), "Due today, 8 pm");
    assert.equal(dayFirst("Due", "2026-11-16", TODAY, "8 pm"), "Due tomorrow, 8 pm");
    assert.equal(dayFirst("Added", "2026-11-14", TODAY, "9:15 pm"), "Added yesterday, 9:15 pm");
    assert.equal(dayFirst("Added", "2026-11-13", TODAY, "8:15 am"), "Added last Friday, 8:15 am");
    // Seven days back is still "last Sunday"; eight is a date.
    assert.equal(dayFirst("Added", "2026-11-08", TODAY), "Added last Sunday");
    assert.equal(dayFirst("Added", "2026-11-07", TODAY), "Added 7 Nov");
    // Ahead, past tomorrow: the date, never "next".
    assert.equal(dayFirst("Due", "2026-11-20", TODAY, "5 pm"), "Due 20 Nov, 5 pm");
    assert.equal(dayFirst("Due", "2027-01-07", TODAY), "Due 7 Jan");
    assert.equal(dayFirst("Due", "2026-12-01", TODAY), "Due 1 Dec");
  });

  test("a phrase with and without its time", () => {
    assert.equal(leadDayTime("Due", "today"), "Due today");
    assert.equal(leadDayTime("Due", "today", "8 pm"), "Due today, 8 pm");
  });

  test("a time takes a colon, and no minutes on the hour", () => {
    assert.equal(colonClock("20:00"), "8 pm");
    assert.equal(colonClock("15:30"), "3:30 pm");
    assert.equal(colonClock("00:05"), "12:05 am");
    assert.equal(colonClock("12:00"), "12 pm");
    // Round 93: a time that can't be on a clock is no time, never the raw text.
    assert.equal(colonClock("soon"), "");
    assert.equal(colonClock("06:86"), "");
    assert.equal(
      dueWords({ date: "2026-11-24", time: "06:86" }, "2026-11-24"),
      dueWords({ date: "2026-11-24" }, "2026-11-24"),
    );
  });

  test("words written elsewhere take the Messages sheet's ordinal and the colon colonClock writes", () => {
    // The server's due words (notify/evaluate.ts dueWhen, format.ts clockTime). Home's own dates have no ordinal.
    assert.equal(restyleWhen("13 Nov"), "13th Nov");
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

describe("how long ago a row was added", () => {
  test("Just now under a minute, then minutes, then hours the same day", () => {
    assert.equal(agoWords(at(TODAY, "13:00"), NOW), "Just now");
    assert.equal(agoWords(`${TODAY}T12:59:30+08:00`, NOW), "Just now");
    // A clock a little ahead of the phone's: still just now.
    assert.equal(agoWords(at(TODAY, "13:02"), NOW), "Just now");
    assert.equal(agoWords(at(TODAY, "12:59"), NOW), "1 minute ago");
    assert.equal(agoWords(at(TODAY, "12:50"), NOW), "10 minutes ago");
    assert.equal(agoWords(at(TODAY, "12:01"), NOW), "59 minutes ago");
    assert.equal(agoWords(at(TODAY, "12:00"), NOW), "1 hour ago");
    assert.equal(agoWords(at(TODAY, "10:15"), NOW), "2 hours ago");
    assert.equal(agoWords(at(TODAY, "00:00"), NOW), "13 hours ago");
  });

  test("Yesterday the calendar day before, in the app's zone, however few hours back", () => {
    assert.equal(agoWords(at("2026-11-14", "23:30"), at(TODAY, "00:40")), "Yesterday");
    assert.equal(agoWords(at("2026-11-14", "08:00"), NOW), "Yesterday");
    // Late on the 14th in UTC is already the 15th in Kuala Lumpur: hours, not Yesterday.
    assert.equal(agoWords("2026-11-14T16:30:00Z", NOW), "12 hours ago");
  });

  test("days up to a week, then the date, with the year only when it isn't this year's", () => {
    assert.equal(agoWords(at("2026-11-13", "08:15"), NOW), "2 days ago");
    assert.equal(agoWords(at("2026-11-08", "08:15"), NOW), "7 days ago");
    assert.equal(agoWords(at("2026-11-07", "08:15"), NOW), "7 Nov");
    assert.equal(agoWords(at("2026-01-07", "08:15"), NOW), "7 Jan");
    assert.equal(agoWords(at("2025-12-31", "08:15"), NOW), "31 Dec 2025");
    assert.equal(agoWords("not a time", NOW), "");
  });
});

describe("when a to-do is due", () => {
  test("today and tomorrow with their time, then the date before the time", () => {
    assert.equal(dueWords({ date: TODAY, time: "20:00" }, TODAY), "Due today, 8 pm");
    assert.equal(dueWords({ date: TODAY, time: null }, TODAY), "Due today");
    assert.equal(dueWords({ date: "2026-11-16", time: "20:00" }, TODAY), "Due tomorrow, 8 pm");
    assert.equal(dueWords({ date: "2026-11-16" }, TODAY), "Due tomorrow");
    assert.equal(dueWords({ date: "2026-11-20", time: "17:00" }, TODAY), "Due 20 Nov, 5 pm");
    assert.equal(dueWords({ date: "2026-11-20" }, TODAY), "Due 20 Nov");
  });

  test("overdue is the word alone; done says Done; no day says nothing", () => {
    assert.equal(OVERDUE, "Overdue");
    assert.equal(dueWords({ date: "2026-11-13", time: "20:00" }, TODAY), "Overdue");
    assert.equal(dueWords({ date: "2026-11-14" }, TODAY), "Overdue");
    assert.equal(dueWords({ date: "2026-11-13", done: true }, TODAY), "Done");
    assert.equal(dueWords({ date: null }, TODAY), "");
    assert.equal(dueWords({ date: TODAY }, ""), "");
  });
});
