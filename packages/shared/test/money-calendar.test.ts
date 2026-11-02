import assert from "node:assert/strict";
import { test } from "node:test";

import {
  currentPm,
  lastPayday,
  naturalStart,
  paydayInForce,
  pmInfo,
  pmLength,
  pmOf,
  shownEnd,
  shownOf,
  shownStart,
  type EngineState,
} from "../src/money/calendar";
import { addDays, daysBetween } from "../src/money/ymd";
import { AINA_STATE, payday } from "./money-fixtures";

const range = (state: EngineState, pm: number) => [shownStart(state, pm), shownEnd(state, pm)];

/** Salary on the 25th since 25 Oct 2026, then the same with a new day. */
const on25: EngineState = {
  firstStart: "2026-10-25",
  setupOn: "2026-11-15",
  paydays: [payday("2026-10-25", 25)],
  moved: {},
};
const newDay = (state: EngineState, after: string, from: string, day: number | "last"): EngineState => ({
  ...state,
  paydays: [...state.paydays, payday(from, day, after)],
});

test("a pay month runs from one payday to the day before the next", () => {
  assert.deepEqual(range(on25, 0), ["2026-10-25", "2026-11-24"]);
  assert.deepEqual(range(on25, 1), ["2026-11-25", "2026-12-24"]);
  assert.equal(pmLength(on25, 0), 31);
  assert.equal(pmLength(on25, 1), 30);
  assert.deepEqual(range(AINA_STATE, 4), ["2026-10-25", "2026-11-24"]);
});

test("a pay month is named by the month it ends in", () => {
  const on28: EngineState = { ...on25, firstStart: "2026-06-28", paydays: [payday("2026-06-28", 28)] };
  assert.deepEqual(range(on28, 0), ["2026-06-28", "2026-07-27"]);
  assert.equal(pmInfo(on28, 0).name, "July");
  assert.equal(pmInfo(on25, 0).name, "November");
  // Across the new year.
  assert.equal(pmInfo(on25, 2).name, "January");
  assert.equal(pmInfo(on25, 2).year, 2027);
  assert.deepEqual(range(on25, 2), ["2026-12-25", "2027-01-24"]);
  // On the 1st, the month ends in the month it started.
  const on1: EngineState = { ...on25, firstStart: "2026-11-01", paydays: [payday("2026-11-01", 1)] };
  assert.equal(pmInfo(on1, 0).name, "November");
  assert.deepEqual(range(on1, 0), ["2026-11-01", "2026-11-30"]);
});

test("pmInfo gives the page the data route sends", () => {
  assert.deepEqual(pmInfo(AINA_STATE, 3), {
    key: 3,
    natural: "2026-09-25",
    from: "2026-09-25",
    to: "2026-10-24",
    length: 30,
    name: "October",
    year: 2026,
  });
});

test("two changes can't follow the same pay month: the one added last wins, and dropping it brings the other back", () => {
  const twentieth = payday("2026-11-20", 20, "2026-10-25");
  const tenth = payday("2026-12-10", 10, "2026-10-25", "job");
  const both: EngineState = { ...on25, paydays: [...on25.paydays, twentieth, tenth] };
  assert.equal(shownStart(both, 1), "2026-12-10");
  assert.equal(shownStart(both, 2), "2027-01-10");
  // Whichever lands first.
  const earlier = payday("2026-11-20", 20, "2026-10-25", "job");
  const tenthFirst: EngineState = { ...on25, paydays: [...on25.paydays, tenth, earlier] };
  assert.equal(shownStart(tenthFirst, 1), "2026-11-20");
  assert.equal(shownStart(tenthFirst, 2), "2026-12-20");

  const dropped: EngineState = { ...on25, paydays: [...on25.paydays, twentieth] };
  assert.equal(shownStart(dropped, 1), "2026-11-20");
});

test("changes after different pay months both stand", () => {
  const state: EngineState = {
    ...on25,
    paydays: [...on25.paydays, payday("2026-11-20", 20, "2026-10-25"), payday("2027-01-05", 5, "2026-12-20")],
  };
  assert.equal(shownStart(state, 1), "2026-11-20");
  assert.equal(shownStart(state, 2), "2026-12-20");
  assert.equal(shownStart(state, 3), "2027-01-05");
  assert.equal(paydayInForce(state), 5);
});

test("the day the pay months run on", () => {
  assert.equal(paydayInForce(on25), 25);
  const superseded: EngineState = {
    ...on25,
    paydays: [...on25.paydays, payday("2026-12-10", 10, "2026-10-25", "job"), payday("2026-11-20", 20, "2026-10-25")],
  };
  assert.equal(paydayInForce(superseded), 20);
});

test("two pay months may share a name after a new day", () => {
  // On the 5th, then the 20th from 20 March: 5 Feb to 4 Mar and 5 Mar to 19 Mar both end in March.
  const state: EngineState = {
    ...on25,
    firstStart: "2027-01-05",
    paydays: [payday("2027-01-05", 5), payday("2027-03-20", 20, "2027-03-05")],
  };
  assert.deepEqual(range(state, 1), ["2027-02-05", "2027-03-04"]);
  assert.deepEqual(range(state, 2), ["2027-03-05", "2027-03-19"]);
  assert.equal(pmInfo(state, 1).name, "March");
  assert.equal(pmInfo(state, 2).name, "March");
  assert.equal(pmInfo(state, 3).name, "April");
});

test("a missing payday falls on the month's last day, and returns to its day after", () => {
  const on31: EngineState = { ...on25, firstStart: "2027-01-31", paydays: [payday("2027-01-31", 31)] };
  assert.deepEqual(
    [0, 1, 2, 3].map((pm) => naturalStart(on31, pm)),
    ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"],
  );
  assert.equal(shownEnd(on31, 0), "2027-02-27");
  assert.equal(pmInfo(on31, 0).name, "February");
  const last: EngineState = { ...on25, firstStart: "2028-01-31", paydays: [payday("2028-01-31", "last")] };
  assert.deepEqual(
    [0, 1, 2].map((pm) => naturalStart(last, pm)),
    ["2028-01-31", "2028-02-29", "2028-03-31"],
  );
});

test("a new day starts where the design's cases say", () => {
  // 15 Nov, this month's row not landed: 20 and 28 still come this month, 10 has gone, so next month.
  const to20 = newDay(on25, "2026-10-25", "2026-11-20", 20);
  assert.deepEqual(range(to20, 0), ["2026-10-25", "2026-11-19"]);
  assert.deepEqual(range(to20, 1), ["2026-11-20", "2026-12-19"]);
  assert.equal(naturalStart(to20, 2), "2026-12-20");

  const to28 = newDay(on25, "2026-10-25", "2026-11-28", 28);
  assert.deepEqual(range(to28, 0), ["2026-10-25", "2026-11-27"]);
  assert.equal(naturalStart(to28, 1), "2026-11-28");

  const to10 = newDay(on25, "2026-10-25", "2026-12-10", 10);
  assert.deepEqual(range(to10, 0), ["2026-10-25", "2026-12-09"]);
  assert.equal(pmLength(to10, 0), 46);
  assert.equal(naturalStart(to10, 1), "2026-12-10");
  assert.equal(naturalStart(to10, 2), "2027-01-10");
});

test("the same new day from a later pay month keeps the payday already passed", () => {
  // 26 Nov, last row 25 Nov: 25 Nov is a start, and there is no 3-day pay month.
  const to28 = newDay(on25, "2026-11-25", "2026-12-28", 28);
  assert.deepEqual(range(to28, 1), ["2026-11-25", "2026-12-27"]);
  assert.equal(pmLength(to28, 1), 33);
  assert.equal(naturalStart(to28, 2), "2026-12-28");

  // The new day alone can't tell these two apart: both first land on 10 Dec.
  const from15Nov = newDay(on25, "2026-10-25", "2026-12-10", 10);
  const from26Nov = newDay(on25, "2026-11-25", "2026-12-10", 10);
  assert.deepEqual(range(from15Nov, 0), ["2026-10-25", "2026-12-09"]);
  assert.deepEqual(range(from26Nov, 0), ["2026-10-25", "2026-11-24"]);
  assert.deepEqual(range(from26Nov, 1), ["2026-11-25", "2026-12-09"]);
});

test("dropping a payday entry gives the natural starts back", () => {
  const added = newDay(on25, "2026-10-25", "2026-12-10", 10);
  assert.equal(naturalStart(added, 1), "2026-12-10");
  const removed: EngineState = { ...added, paydays: added.paydays.slice(0, 1) };
  assert.equal(naturalStart(removed, 1), "2026-11-25");
  assert.equal(naturalStart(removed, 2), "2026-12-25");
});

test("a later entry still lands when the one before it was dropped", () => {
  // Its `after` was a start on the day that's gone, so the walk stops at the last start before it.
  const state: EngineState = {
    ...on25,
    paydays: [payday("2026-10-25", 25), payday("2027-02-05", 5, "2027-01-10")],
  };
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((pm) => naturalStart(state, pm)),
    ["2026-10-25", "2026-11-25", "2026-12-25", "2027-02-05", "2027-03-05"],
  );
});

test("an entry with no `after` runs the old day up to its first date", () => {
  const state: EngineState = { ...on25, paydays: [payday("2026-10-25", 25), payday("2026-12-10", 10)] };
  assert.deepEqual(
    [0, 1, 2].map((pm) => naturalStart(state, pm)),
    ["2026-10-25", "2026-11-25", "2026-12-10"],
  );
});

test("payday entries work in any stored order", () => {
  const state: EngineState = { ...on25, paydays: [payday("2026-11-20", 20, "2026-10-25"), payday("2026-10-25", 25)] };
  assert.equal(naturalStart(state, 1), "2026-11-20");
  assert.equal(naturalStart(state, 2), "2026-12-20");
});

test("moving a start changes that pay month only and keeps its natural date", () => {
  const moved: EngineState = { ...on25, moved: { "2026-11-25": "2026-11-28" } };
  assert.deepEqual(range(moved, 0), ["2026-10-25", "2026-11-27"]);
  assert.deepEqual(range(moved, 1), ["2026-11-28", "2026-12-24"]);
  assert.deepEqual(range(moved, 2), ["2026-12-25", "2027-01-24"]);
  assert.equal(naturalStart(moved, 1), "2026-11-25");
  assert.equal(pmInfo(moved, 1).natural, "2026-11-25");
  assert.equal(pmInfo(moved, 1).from, "2026-11-28");
  assert.equal(shownOf(moved, "2026-11-25"), "2026-11-28");
  assert.equal(shownOf(moved, "2026-12-25"), "2026-12-25");
});

test("a moved month whose date a new day has passed by is ignored", () => {
  const state: EngineState = {
    ...newDay(on25, "2026-10-25", "2026-11-20", 20),
    moved: { "2026-11-25": "2026-11-28" },
  };
  assert.equal(shownStart(state, 1), "2026-11-20");
  assert.equal(shownEnd(state, 0), "2026-11-19");
});

test("pmOf finds the pay month a date falls in", () => {
  assert.equal(pmOf(on25, "2026-10-25"), 0);
  assert.equal(pmOf(on25, "2026-11-24"), 0);
  assert.equal(pmOf(on25, "2026-11-25"), 1);
  assert.equal(pmOf(on25, "2027-11-30"), 13);
  const moved: EngineState = { ...on25, moved: { "2026-11-25": "2026-11-28" } };
  assert.equal(pmOf(moved, "2026-11-27"), 0);
  assert.equal(pmOf(moved, "2026-11-28"), 1);
});

test("a date before the first pay month falls in none", () => {
  assert.equal(pmOf(on25, "2026-10-24"), null);
  assert.equal(pmOf(on25, "2020-01-01"), null);
  // The first pay month's start can move earlier, and takes those days in.
  const earlier: EngineState = { ...on25, moved: { "2026-10-25": "2026-10-20" } };
  assert.equal(pmOf(earlier, "2026-10-20"), 0);
  assert.equal(pmOf(earlier, "2026-10-19"), null);
});

test("the current pay month is the one today falls in", () => {
  assert.equal(currentPm(on25, "2026-11-15"), 0);
  assert.equal(currentPm(on25, "2026-11-25"), 1);
  assert.equal(currentPm(AINA_STATE, "2026-11-15"), 4);
  // A clock that reads before the first pay month still has one to show.
  assert.equal(currentPm(on25, "2026-01-01"), 0);
});

test("her last payday is the first start", () => {
  assert.equal(lastPayday("2026-11-15", 25), "2026-10-25");
  assert.equal(lastPayday("2026-11-25", 25), "2026-11-25");
  assert.equal(lastPayday("2026-11-26", 25), "2026-11-25");
  assert.equal(lastPayday("2026-03-15", 31), "2026-02-28");
  assert.equal(lastPayday("2026-02-28", 31), "2026-02-28");
  assert.equal(lastPayday("2026-02-27", "last"), "2026-01-31");
  assert.equal(lastPayday("2027-01-10", 25), "2026-12-25");
});

test("a pay month has to be a whole number, from 0", () => {
  for (const pm of [-1, 1.5, Number.NaN, 1e9]) assert.throws(() => shownStart(on25, pm), RangeError, String(pm));
});

test("every day of three years falls in exactly one pay month, with no gaps", () => {
  // A small seeded generator, so a failure repeats.
  let seed = 20261115;
  const next = (n: number) => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return Math.floor((seed / 4294967296) * n);
  };
  for (let round = 0; round < 40; round++) {
    const firstDay = 1 + next(31);
    const first = `2026-0${1 + next(9)}-${String(Math.min(firstDay, 28)).padStart(2, "0")}`;
    const paydays = [payday(first, firstDay > 28 ? "last" : firstDay)];
    // New days, each from a later start than the last.
    let state: EngineState = { firstStart: first, setupOn: first, paydays, moved: {} };
    for (let pm = 2; pm < 36; pm += 3 + next(12)) {
      const after = naturalStart(state, pm);
      const day = 1 + next(28);
      const candidate = `${after.slice(0, 8)}${String(day).padStart(2, "0")}`;
      const from = candidate > after ? candidate : addDays(after, 28 + next(3));
      state = { ...state, paydays: [...state.paydays, payday(from, day, after)] };
    }
    // Moved starts, inside their neighbours.
    const moved: Record<string, string> = {};
    for (let pm = 1; pm < 36; pm += 2 + next(5)) {
      const natural = naturalStart(state, pm);
      const before = daysBetween(naturalStart(state, pm - 1), natural);
      const after = daysBetween(natural, naturalStart(state, pm + 1));
      const shift = next(before + after - 1) - (before - 1);
      if (shift !== 0) moved[natural] = addDays(natural, shift);
    }
    state = { ...state, moved };

    for (let pm = 0; pm < 36; pm++) {
      assert.equal(shownStart(state, pm + 1), addDays(shownEnd(state, pm), 1));
      assert.ok(pmLength(state, pm) >= 1, `pm ${pm} is empty: ${JSON.stringify(state)}`);
    }
    let pm = 0;
    for (let day = shownStart(state, 0); day <= shownEnd(state, 35); day = addDays(day, 1)) {
      if (day > shownEnd(state, pm)) pm += 1;
      assert.equal(pmOf(state, day), pm, `${day} in ${JSON.stringify(state)}`);
    }
  }
});
