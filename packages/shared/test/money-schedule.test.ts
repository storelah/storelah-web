import assert from "node:assert/strict";
import { test } from "node:test";

import { pmLength, shownStart, type EngineState } from "../src/money/calendar";
import { amountOn, expectedRows, nameKey, nextDue, occurrences, type RepeatSource } from "../src/money/schedule";
import { AINA_STATE, payday, rm, SALARY } from "./money-fixtures";

const TUTORING: RepeatSource = {
  id: "tutoring",
  name: "Tutoring",
  day: 20,
  startsPayMonth: false,
  steps: [{ from: "2026-11-01", amount: rm(300) }],
  until: null,
  nextNatural: "2026-11-20",
};

test("a source's amount is the step in effect on the natural date", () => {
  const raised: RepeatSource = {
    ...SALARY,
    steps: [
      { from: "2026-06-25", amount: rm(3300) },
      { from: "2026-11-25", amount: rm(3800) },
    ],
  };
  assert.equal(amountOn(raised, "2026-06-25"), rm(3300));
  assert.equal(amountOn(raised, "2026-10-25"), rm(3300));
  assert.equal(amountOn(raised, "2026-11-24"), rm(3300));
  assert.equal(amountOn(raised, "2026-11-25"), rm(3800));
  assert.equal(amountOn(raised, "2030-01-25"), rm(3800));
});

test("nothing before it starts, nothing past its end", () => {
  assert.equal(amountOn(TUTORING, "2026-10-20"), 0);
  const stopped: RepeatSource = { ...SALARY, until: "2026-09-25" };
  assert.equal(amountOn(stopped, "2026-09-25"), rm(3300));
  assert.equal(amountOn(stopped, "2026-09-26"), 0);
  assert.equal(amountOn(stopped, "2026-10-25"), 0);
});

test("steps work in any stored order", () => {
  const source: RepeatSource = {
    ...SALARY,
    steps: [
      { from: "2026-11-25", amount: rm(3800) },
      { from: "2026-06-25", amount: rm(3300) },
    ],
  };
  assert.equal(amountOn(source, "2026-10-25"), rm(3300));
  assert.equal(amountOn(source, "2026-12-25"), rm(3800));
});

test("the source that starts a pay month lands on the natural starts", () => {
  assert.deepEqual(occurrences(SALARY, AINA_STATE, "2026-10-01", "2027-01-31"), [
    "2026-10-25",
    "2026-11-25",
    "2026-12-25",
    "2027-01-25",
  ]);
  const moved: EngineState = { ...AINA_STATE, moved: { "2026-11-25": "2026-11-28" } };
  // Occurrences are natural dates, so a move doesn't touch them.
  assert.deepEqual(occurrences(SALARY, moved, "2026-11-01", "2026-12-31"), ["2026-11-25", "2026-12-25"]);
  const newDay: EngineState = {
    ...AINA_STATE,
    paydays: [...AINA_STATE.paydays, payday("2026-11-20", 20, "2026-10-25")],
  };
  assert.deepEqual(occurrences(SALARY, newDay, "2026-10-01", "2026-12-31"), ["2026-10-25", "2026-11-20", "2026-12-20"]);
});

test("each other source lands on its own day, and moves no boundary", () => {
  const onThe15th: RepeatSource = { ...TUTORING, day: 15, nextNatural: "2026-11-15" };
  assert.deepEqual(occurrences(onThe15th, AINA_STATE, "2026-11-01", "2027-01-31"), [
    "2026-11-15",
    "2026-12-15",
    "2027-01-15",
  ]);
  // Pay months come from the payday history alone: there's no source on the 15th in them.
  assert.equal(shownStart(AINA_STATE, 5), "2026-11-25");
  assert.equal(pmLength(AINA_STATE, 4), 31);
});

test("a missing day falls on the month's last day for a source too", () => {
  const on31: RepeatSource = { ...TUTORING, day: 31, steps: [{ from: "2027-01-01", amount: rm(100) }] };
  assert.deepEqual(occurrences(on31, AINA_STATE, "2027-01-01", "2027-04-30"), [
    "2027-01-31",
    "2027-02-28",
    "2027-03-31",
    "2027-04-30",
  ]);
  const last: RepeatSource = { ...on31, day: "last" };
  assert.deepEqual(occurrences(last, AINA_STATE, "2027-02-01", "2027-02-28"), ["2027-02-28"]);
});

test("occurrences stop before its start and past its end", () => {
  assert.deepEqual(occurrences(TUTORING, AINA_STATE, "2026-09-01", "2026-12-31"), ["2026-11-20", "2026-12-20"]);
  const stopped: RepeatSource = { ...TUTORING, until: "2026-11-30" };
  assert.deepEqual(occurrences(stopped, AINA_STATE, "2026-09-01", "2027-02-28"), ["2026-11-20"]);
  const ended: RepeatSource = { ...SALARY, until: "2026-09-25" };
  assert.deepEqual(occurrences(ended, AINA_STATE, "2026-08-01", "2027-02-28"), ["2026-08-25", "2026-09-25"]);
});

test("nextDue walks forward from a natural date", () => {
  assert.deepEqual(nextDue(SALARY, AINA_STATE, "2026-10-25"), { natural: "2026-11-25", due: "2026-11-25" });
  assert.deepEqual(nextDue(TUTORING, AINA_STATE, "2026-11-20"), { natural: "2026-12-20", due: "2026-12-20" });
  // 31 January, then 28 February, then 31 March.
  const on31: RepeatSource = { ...TUTORING, day: 31, steps: [{ from: "2027-01-01", amount: rm(100) }] };
  assert.equal(nextDue(on31, AINA_STATE, "2027-01-31")?.natural, "2027-02-28");
  assert.equal(nextDue(on31, AINA_STATE, "2027-02-28")?.natural, "2027-03-31");
});

test("a moved month changes where a row lands, not its natural date", () => {
  const moved: EngineState = { ...AINA_STATE, moved: { "2026-11-25": "2026-11-28" } };
  assert.deepEqual(nextDue(SALARY, moved, "2026-10-25"), { natural: "2026-11-25", due: "2026-11-28" });
  assert.deepEqual(nextDue(SALARY, moved, "2026-11-25"), { natural: "2026-12-25", due: "2026-12-25" });
  // Only the source that starts the pay month moves with it.
  const on25: RepeatSource = { ...TUTORING, day: 25 };
  assert.deepEqual(nextDue(on25, moved, "2026-10-25"), { natural: "2026-11-25", due: "2026-11-25" });
});

test("with nothing before it, nextDue is the source's first date", () => {
  // Tutoring from 1 Jan on the 28th lands first on 28 Jan.
  const late: RepeatSource = { ...TUTORING, day: 28, steps: [{ from: "2027-01-01", amount: rm(300) }] };
  assert.deepEqual(nextDue(late, AINA_STATE), { natural: "2027-01-28", due: "2027-01-28" });
  // Job on the 10th from 1 Dec, starting pay months once a new day says so.
  const job: RepeatSource = { ...SALARY, id: "job", day: 10, steps: [{ from: "2026-12-01", amount: rm(4000) }] };
  const state: EngineState = {
    ...AINA_STATE,
    paydays: [...AINA_STATE.paydays, payday("2026-12-10", 10, "2026-10-25", "job")],
  };
  assert.deepEqual(nextDue(job, state), { natural: "2026-12-10", due: "2026-12-10" });
});

test("a stopped source has no next row", () => {
  assert.equal(nextDue({ ...SALARY, until: "2026-10-25" }, AINA_STATE, "2026-10-25"), null);
  assert.equal(nextDue({ ...TUTORING, until: "2026-11-30" }, AINA_STATE, "2026-11-20"), null);
});

test("a source whose only step is nothing has no next row, and the walk ends", () => {
  const nothing: RepeatSource = { ...TUTORING, steps: [{ from: "2026-11-01", amount: 0 }] };
  assert.equal(nextDue(nothing, AINA_STATE), null);
  const noSteps: RepeatSource = { ...TUTORING, steps: [] };
  assert.equal(nextDue(noSteps, AINA_STATE), null);
});

test("expected rows start at the cursor and read the step on their natural date", () => {
  const rows = expectedRows([SALARY, TUTORING], AINA_STATE, "2026-11-01", "2026-12-24");
  assert.deepEqual(rows, [
    { sourceId: "tutoring", what: "Tutoring", natural: "2026-11-20", date: "2026-11-20", amount: rm(300) },
    { sourceId: "salary", what: "Salary", natural: "2026-11-25", date: "2026-11-25", amount: rm(3300) },
    { sourceId: "tutoring", what: "Tutoring", natural: "2026-12-20", date: "2026-12-20", amount: rm(300) },
  ]);
  // Behind the cursor is already a row.
  assert.deepEqual(expectedRows([SALARY], AINA_STATE, "2026-10-25", "2026-11-24"), []);
});

test("expected rows look the amount up by natural and land where the month shows", () => {
  const moved: EngineState = { ...AINA_STATE, moved: { "2026-11-25": "2026-11-28" } };
  const raised: RepeatSource = {
    ...SALARY,
    steps: [
      { from: "2026-06-25", amount: rm(3300) },
      { from: "2026-11-25", amount: rm(3800) },
    ],
  };
  assert.deepEqual(expectedRows([raised], moved, "2026-11-28", "2026-12-24"), [
    { sourceId: "salary", what: "Salary", natural: "2026-11-25", date: "2026-11-28", amount: rm(3800) },
  ]);
  assert.deepEqual(expectedRows([raised], moved, "2026-10-25", "2026-11-27"), []);
});

test("a held cursor keeps every payday it hasn't posted", () => {
  const behind: RepeatSource = { ...SALARY, nextNatural: "2026-09-25" };
  assert.deepEqual(
    expectedRows([behind], AINA_STATE, "2026-09-01", "2026-11-30").map((r) => r.natural),
    ["2026-09-25", "2026-10-25", "2026-11-25"],
  );
});

test("a finished source expects nothing", () => {
  assert.deepEqual(expectedRows([{ ...SALARY, nextNatural: null }], AINA_STATE, "2026-11-01", "2027-11-01"), []);
  assert.deepEqual(expectedRows([{ ...SALARY, until: "2026-10-25" }], AINA_STATE, "2026-11-01", "2027-11-01"), []);
});

test("names match whatever their case or spaces", () => {
  assert.equal(nameKey("  To Mum "), nameKey("to mum"));
  assert.notEqual(nameKey("Rent"), nameKey("Rent 2"));
});

test("a starter's From that no pay month reaches stops looking", () => {
  for (const from of ["9999-12-31", "zzz"]) {
    const unreachable = { ...SALARY, steps: [{ from, amount: 100 }], nextNatural: from };
    assert.equal(nextDue(unreachable, AINA_STATE), null);
    assert.deepEqual(occurrences(unreachable, AINA_STATE, from, "9999-12-31"), []);
    assert.deepEqual(expectedRows([unreachable], AINA_STATE, "2026-01-01", "9999-12-31"), []);
  }
});
