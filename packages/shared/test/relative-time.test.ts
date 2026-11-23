/** `relativeTime` (src/format.ts): a time the person can't change, said relative to now (R44-SPEC §3). */
import assert from "node:assert/strict";
import { test } from "node:test";

import { JUST_NOW_AHEAD_MS, relativeTime } from "../src/format";

// Tuesday 24 November 2026, 9:00 pm in Kuala Lumpur (UTC+8)
const NOW = "2026-11-24T21:00:00+08:00";
const at = (local: string) => `${local}+08:00`;

test("just now, then minutes, then hours while it's the same day", () => {
  assert.equal(relativeTime(at("2026-11-24T20:59:30"), NOW), "Just now");
  assert.equal(relativeTime(NOW, NOW), "Just now");
  assert.equal(relativeTime(at("2026-11-24T20:55:00"), NOW), "5 min ago");
  assert.equal(relativeTime(at("2026-11-24T20:01:00"), NOW), "59 min ago");
  assert.equal(relativeTime(at("2026-11-24T20:00:00"), NOW), "1 hour ago");
  assert.equal(relativeTime(at("2026-11-24T19:00:00"), NOW), "2 hours ago");
  assert.equal(relativeTime(at("2026-11-24T00:10:00"), NOW), "20 hours ago");
});

test("yesterday with its time, from midnight on", () => {
  assert.equal(relativeTime(at("2026-11-23T20:17:00"), NOW), "Yesterday, 8:17 pm");
  assert.equal(relativeTime(at("2026-11-23T23:30:00"), at("2026-11-24T00:30:00")), "Yesterday, 11:30 pm");
});

test("the weekday within 6 days, then the date, the year only when it isn't this year", () => {
  assert.equal(relativeTime(at("2026-11-20T20:17:00"), NOW), "Fri, 8:17 pm");
  assert.equal(relativeTime(at("2026-11-18T08:05:00"), NOW), "Wed, 8:05 am");
  assert.equal(relativeTime(at("2026-11-17T20:17:00"), NOW), "17 Nov, 8:17 pm");
  assert.equal(relativeTime(at("2026-11-13T20:17:00"), NOW), "13 Nov, 8:17 pm");
  assert.equal(relativeTime(at("2025-12-30T12:00:00"), NOW), "30 Dec 2025, 12:00 pm");
  assert.equal(relativeTime(at("2026-01-01T00:00:00"), "2027-01-10T09:00:00+08:00"), "1 Jan 2026, 12:00 am");
});

test("a moment counts in the app's zone, or the one asked for", () => {
  // 23 Nov 22:00 UTC is 24 Nov 6 am in Kuala Lumpur: today there, yesterday in UTC
  assert.equal(relativeTime("2026-11-23T22:00:00Z", NOW), "15 hours ago");
  assert.equal(relativeTime("2026-11-23T22:00:00Z", NOW, { timeZone: "UTC" }), "Yesterday, 10:00 pm");
});

test("a time a little ahead of now, as a server's right after a save, is just now", () => {
  const nowMs = new Date(NOW).getTime();
  assert.equal(relativeTime(nowMs + 1, nowMs), "Just now");
  assert.equal(relativeTime(nowMs + 1_000, nowMs), "Just now");
  assert.equal(relativeTime(at("2026-11-24T21:00:01"), NOW), "Just now");
  assert.equal(relativeTime(at("2026-11-24T21:03:00"), NOW), "Just now");
  assert.equal(relativeTime(nowMs + JUST_NOW_AHEAD_MS, nowMs), "Just now");
  // further ahead it says when, today
  assert.equal(relativeTime(nowMs + JUST_NOW_AHEAD_MS + 60_000, nowMs), "Today, 9:06 pm");
  // 59 s behind is still just now; a minute behind is a minute ago
  assert.equal(relativeTime(nowMs - 59_999, nowMs), "Just now");
  assert.equal(relativeTime(nowMs - 60_000, nowMs), "1 min ago");
});

test("dates, numbers and anything else", () => {
  assert.equal(relativeTime(new Date(NOW).getTime() - 3 * 60_000, NOW), "3 min ago");
  assert.equal(relativeTime(new Date(NOW), new Date(NOW)), "Just now");
  assert.equal(relativeTime(at("2026-11-24T22:30:00"), NOW), "Today, 10:30 pm");
  assert.equal(relativeTime("not a time", NOW), "not a time");
});
