import assert from "node:assert/strict";
import { test } from "node:test";

import { aroundCurrent, pageOf, pageWindow, parseKey, readRange } from "../src/blocks/pages";

test("a month pager's window, keys and pages", () => {
  const w = pageWindow({ by: "month", from: -11, to: "current" }, "2026-11-15");
  assert.deepEqual(w, { first: "2025-12", current: "2026-11", last: "2026-11" });
  assert.deepEqual(aroundCurrent("month", w), ["2026-10", "2026-11"]);
  assert.deepEqual(pageOf("month", "2026-02"), { key: "2026-02", from: "2026-02-01", to: "2026-02-28", name: "February" });
  assert.equal(parseKey("month", "2026-13"), null);
});

test("a week pager's keys are Mondays", () => {
  const w = pageWindow({ by: "week", from: -2, to: 1 }, "2026-11-15");
  assert.deepEqual(w, { first: "2026-10-26", current: "2026-11-09", last: "2026-11-16" });
  assert.deepEqual(pageOf("week", "2026-11-09"), { key: "2026-11-09", from: "2026-11-09", to: "2026-11-15", name: "Week of 9 Nov" });
  assert.equal(parseKey("week", "2026-11-10"), null);
  assert.equal(parseKey("week", "2026-11-09"), "2026-11-09");
});

test("a read's days: offsets, the page, to date and up to", () => {
  assert.deepEqual(readRange({ by: "calendar", preset: "week", offset: -1, toDate: true }, "2026-10-31"), { from: "2026-10-19", to: "2026-10-25" });
  assert.deepEqual(readRange({ by: "calendar", preset: "month", toDate: true }, "2026-10-31"), { from: "2026-10-01", to: "2026-11-01" });
  assert.deepEqual(readRange({ by: "calendar", preset: "today", upTo: true }, "2026-10-31"), { from: null, to: "2026-11-01" });
  const page = pageOf("month", "2026-02");
  assert.deepEqual(readRange({ by: "calendar", preset: "month", offset: "page" }, "2026-10-31", page), { from: "2026-02-01", to: "2026-03-01" });
  assert.equal(readRange(undefined, "2026-10-31"), null);
});
