import assert from "node:assert/strict";
import { test } from "node:test";

import { shownStart, type EngineState } from "../src/money/calendar";
import {
  applyCommand,
  applyEffects,
  type Actor,
  type CommandFacts,
  type MoneyCommand,
  type MoneyEffects,
} from "../src/money/commands";
import { expectedRows, type RepeatSource } from "../src/money/schedule";
import { payMonth, today, type CommitmentRow, type PlanRow } from "../src/money/values";
import { ainaCommands, AINA_STATE, firstMonth, rm, SALARY, tickTo } from "./money-fixtures";

const TUTORING: RepeatSource = {
  id: "tutoring",
  name: "Tutoring",
  day: 20,
  startsPayMonth: false,
  steps: [{ from: "2026-11-01", amount: rm(300) }],
  until: null,
  nextNatural: "2026-11-20",
};

const SALARY_ROWS = ["2026-06-25", "2026-07-25", "2026-08-25", "2026-09-25", "2026-10-25"];

function effects(facts: CommandFacts, command: MoneyCommand, actor: Actor = "person"): MoneyEffects {
  const result = applyCommand(facts, command, actor);
  assert.ok(result.ok, result.ok ? "" : result.refusal);
  return result.effects;
}

const run = (facts: CommandFacts, command: MoneyCommand, actor: Actor = "person") =>
  applyEffects(facts, effects(facts, command, actor));

function refusal(facts: CommandFacts, command: MoneyCommand): string {
  const result = applyCommand(facts, command, "person");
  assert.ok(!result.ok, "It should have been refused.");
  return result.refusal;
}

const NOTHING: MoneyEffects = { inserts: [], patches: [], sources: [], state: null, notices: [] };

const sourceOf = (facts: CommandFacts, id = "salary") => {
  const source = facts.sources.find((s) => s.id === id);
  assert.ok(source);
  return source;
};

const newAmount = (from: string, amount: number, sourceId = "salary"): MoneyCommand => ({
  kind: "newAmount",
  sourceId,
  from,
  amount,
});

const stop = (last: string, sourceId = "salary"): MoneyCommand => ({ kind: "stopSource", sourceId, last });

const newDay = (day: number | "last", sourceId = "salary"): MoneyCommand => ({ kind: "newDay", sourceId, day });

// ---- a new amount -------------------------------------------------------------------------------------------------

test("a late raise adds a top-up on each passed row, and the rows stay", () => {
  const facts = ainaCommands();
  const done = effects(facts, newAmount("2026-09-25", rm(3800)));
  assert.deepEqual(
    done.inserts.map((row) => [row.date, row.what, row.amount, row.posting.natural, row.posting.kind, row.posting.of]),
    [
      ["2026-09-25", "Top-up", rm(500), "2026-09-25", "topup", "salary-3"],
      ["2026-10-25", "Top-up", rm(500), "2026-10-25", "topup", "salary-4"],
    ],
  );
  assert.deepEqual(done.patches, []);
  assert.deepEqual(
    sourceOf({ ...facts, sources: done.sources.flatMap((s) => (s.op === "set" ? [s.source] : [])) }).steps,
    [
      { from: "2026-06-25", amount: rm(3300) },
      { from: "2026-09-25", amount: rm(3800) },
    ],
  );

  // poc.html's figures for the same change.
  const after = applyEffects(facts, done);
  assert.equal(payMonth(after, 3).moneyIn, rm(3800));
  assert.equal(payMonth(after, 3).kept, rm(800));
  assert.equal(payMonth(after, 4).moneyIn, rm(3800));
  assert.equal(payMonth(after, 4).kept, rm(964));
  assert.equal(payMonth(after, 4).free, rm(1416));
  assert.equal(payMonth(after, 5).moneyIn, rm(3800));
  assert.equal(today(after).limit, rm(61));
  // The app's rows themselves never change.
  for (const date of SALARY_ROWS) {
    assert.equal(after.moneyIn.find((row) => row.what === "Salary" && row.date === date)?.amount, rm(3300));
  }
});

test("a new amount from the next payday adds no row until it lands", () => {
  const facts = ainaCommands();
  const done = effects(facts, newAmount("2026-11-25", rm(3800)));
  assert.deepEqual(done.inserts, []);
  const after = applyEffects(facts, done);
  assert.equal(payMonth(after, 4).moneyIn, rm(3300));
  assert.equal(today(after).limit, rm(21));
  assert.equal(payMonth(after, 5).moneyIn, rm(3800));
  assert.equal(payMonth(after, 5).free, rm(1416));
  assert.deepEqual(expectedRows(after.sources, after.state, "2026-11-25", "2026-11-25")[0]?.amount, rm(3800));
  const landed = tickTo(after, "2026-11-25");
  assert.equal(landed.moneyIn.find((row) => row.date === "2026-11-25")?.amount, rm(3800));
});

test("a top-up sits on the row's shown date, and is looked up by its natural one", () => {
  const moved: EngineState = { ...AINA_STATE, moved: { "2026-10-25": "2026-10-28" } };
  const base = ainaCommands();
  const facts: CommandFacts = {
    ...base,
    state: moved,
    moneyIn: base.moneyIn.map((row) => (row.id === "salary-4" ? { ...row, date: "2026-10-28" } : row)),
  };
  const [row] = effects(facts, newAmount("2026-10-25", rm(3800))).inserts;
  assert.equal(row.date, "2026-10-28");
  assert.equal(row.posting.natural, "2026-10-25");
});

test("a change slotted before a later one runs until it, and rows after keep the later amount", () => {
  const raised = run(ainaCommands(), newAmount("2026-09-25", rm(3800)));
  const done = effects(raised, newAmount("2026-08-25", rm(3500)));
  assert.deepEqual(
    done.inserts.map((row) => [row.date, row.amount]),
    [["2026-08-25", rm(200)]],
  );
  const after = applyEffects(raised, done);
  assert.equal(payMonth(after, 2).moneyIn, rm(3900)); // Its row at 3,500 and August's RM 400 logo job.
  assert.equal(payMonth(after, 3).moneyIn, rm(3800));
  assert.equal(payMonth(after, 4).moneyIn, rm(3800));
  assert.equal(payMonth(after, 5).moneyIn, rm(3800));
});

test("a second change counts the top-ups before it: row + its top-ups = step", () => {
  const raised = run(ainaCommands(), newAmount("2026-09-25", rm(3800)));
  const done = effects(raised, newAmount("2026-10-25", rm(4000)));
  assert.deepEqual(
    done.inserts.map((row) => [row.date, row.amount, row.posting.of]),
    [["2026-10-25", rm(200), "salary-4"]],
  );
  const after = applyEffects(raised, done);
  assert.equal(payMonth(after, 3).moneyIn, rm(3800));
  assert.equal(payMonth(after, 4).moneyIn, rm(4000));
  assert.equal(payMonth(after, 4).kept, rm(1164));
  assert.equal(today(after).limit, rm(77));
});

test("a lower amount adds negative top-ups", () => {
  const after = run(ainaCommands(), newAmount("2026-09-25", rm(3000)));
  assert.deepEqual(
    after.moneyIn.filter((row) => row.what === "Top-up").map((row) => [row.date, row.amount]),
    [
      ["2026-09-25", -rm(300)],
      ["2026-10-25", -rm(300)],
    ],
  );
  assert.equal(payMonth(after, 3).kept, 0);
  assert.equal(payMonth(after, 4).free, rm(776));
});

test("a one-off beside a row isn't carried", () => {
  const base = ainaCommands();
  const facts: CommandFacts = {
    ...base,
    moneyIn: [...base.moneyIn, { id: "leave", what: "Unpaid leave", amount: -rm(200), date: "2026-10-25" }],
    postings: [
      ...base.postings,
      { recordId: "leave", sourceId: "salary", natural: "2026-10-25", kind: "beside", of: "salary-4" },
    ],
  };
  const done = effects(facts, newAmount("2026-10-25", rm(3800)));
  assert.deepEqual(
    done.inserts.map((row) => row.amount),
    [rm(500)],
  );
  assert.equal(payMonth(applyEffects(facts, done), 4).moneyIn, rm(3600));
});

test("already that amount on this date is a no-op", () => {
  const facts = ainaCommands();
  assert.deepEqual(effects(facts, newAmount("2026-11-25", rm(3300))), NOTHING);
  assert.deepEqual(effects(facts, newAmount("2026-09-25", rm(3300))), NOTHING);
  const raised = run(facts, newAmount("2026-09-25", rm(3800)));
  assert.deepEqual(effects(raised, newAmount("2026-09-25", rm(3800))), NOTHING);
  assert.deepEqual(effects(raised, newAmount("2026-10-25", rm(3800))), NOTHING);
});

test("a repeated new amount replaces its own step", () => {
  const raised = run(ainaCommands(), newAmount("2026-11-25", rm(3800)));
  const again = run(raised, newAmount("2026-11-25", rm(3900)));
  assert.deepEqual(sourceOf(again).steps, [
    { from: "2026-06-25", amount: rm(3300) },
    { from: "2026-11-25", amount: rm(3900) },
  ]);
});

test("steps stay in date order whichever came first", () => {
  const raised = run(ainaCommands(), newAmount("2026-11-25", rm(3800)));
  const slotted = run(raised, newAmount("2026-09-25", rm(3500)));
  assert.deepEqual(
    sourceOf(slotted).steps.map((step) => step.from),
    ["2026-06-25", "2026-09-25", "2026-11-25"],
  );
});

test("a change starts on a pay-month start, and the words say the next one", () => {
  const facts = ainaCommands();
  assert.equal(refusal(facts, newAmount("2026-11-01", rm(3800))), "Pick a payday. The next one is 25 Nov.");
  assert.equal(refusal(facts, newAmount("not a day", rm(3800))), "Pick a payday. The next one is 25 Nov.");
  assert.equal(refusal(facts, newAmount("2026-02-30", rm(3800))), "Pick a payday. The next one is 25 Nov.");
  // It reads the next payday where it shows.
  const moved: CommandFacts = { ...facts, state: { ...AINA_STATE, moved: { "2026-11-25": "2026-11-28" } } };
  assert.equal(refusal(moved, newAmount("2026-11-01", rm(3800))), "Pick a payday. The next one is 28 Nov.");
});

test("a moved month's shown start means that month, and the step goes on its natural date", () => {
  const facts: CommandFacts = { ...ainaCommands(), state: { ...AINA_STATE, moved: { "2026-11-25": "2026-11-28" } } };
  const after = run(facts, newAmount("2026-11-28", rm(3800)));
  assert.deepEqual(sourceOf(after).steps[1], { from: "2026-11-25", amount: rm(3800) });
});

test("the wheel's reach: 4 pay months back, 6 ahead, never before the first", () => {
  const facts = ainaCommands({ today: "2027-01-10" });
  assert.ok(applyCommand(facts, newAmount("2026-08-25", rm(3800)), "person").ok);
  assert.equal(refusal(facts, newAmount("2026-07-25", rm(3800))), "Pick a payday. The next one is 25 Jan.");
  assert.ok(applyCommand(facts, newAmount("2027-06-25", rm(3800)), "person").ok);
  assert.equal(refusal(facts, newAmount("2027-07-25", rm(3800))), "Pick a payday. The next one is 25 Jan.");
  // Nothing comes before the first pay month: 25 May isn't one.
  assert.equal(refusal(ainaCommands(), newAmount("2026-05-25", rm(3800))), "Pick a payday. The next one is 25 Nov.");
});

test("a source's first date is the one date besides a payday, and it replaces the first step", () => {
  const facts = ainaCommands({ sources: [SALARY, TUTORING] });
  const after = run(facts, newAmount("2026-11-01", rm(400), "tutoring"));
  assert.deepEqual(sourceOf(after, "tutoring").steps, [{ from: "2026-11-01", amount: rm(400) }]);
  // Nothing before it starts.
  assert.equal(
    refusal(facts, newAmount("2026-10-25", rm(400), "tutoring")),
    "Tutoring starts on 1 Nov. Pick that day or later.",
  );
});

test("a new amount's limits are the money field's", () => {
  const facts = ainaCommands({ sources: [SALARY, TUTORING] });
  const next = "2026-11-25";
  assert.equal(refusal(facts, newAmount(next, rm(499))), "At least RM 500 a month.");
  assert.ok(applyCommand(facts, newAmount(next, rm(500)), "person").ok);
  assert.equal(refusal(facts, newAmount(next, rm(100000) + 1)), "No more than RM 100,000 a month.");
  assert.ok(applyCommand(facts, newAmount(next, rm(100000)), "person").ok);
  // A side source only has to be something.
  assert.ok(applyCommand(facts, newAmount(next, rm(1), "tutoring"), "person").ok);
  assert.equal(refusal(facts, newAmount(next, 0, "tutoring")), "At least RM 1 a month.");
  assert.equal(refusal(facts, newAmount(next, -rm(5), "tutoring")), "At least RM 1 a month.");
  assert.equal(refusal(facts, newAmount(next, 33.5)), "Enter an amount in ringgit.");
  assert.equal(refusal(facts, newAmount(next, Number.NaN)), "Enter an amount in ringgit.");
});

test("a stopped or unknown source takes no new amount", () => {
  const stopped = run(ainaCommands(), stop("2026-10-25"));
  assert.equal(refusal(stopped, newAmount("2026-11-25", rm(3800))), "Salary has stopped.");
  assert.equal(refusal(stopped, newAmount("2026-11-25", rm(3800), "nope")), "That money isn't here any more.");
});

// ---- this stopped -------------------------------------------------------------------------------------------------

test("stop: later rows stay with negative top-ups, and pay months run on", () => {
  const facts = ainaCommands();
  const done = effects(facts, stop("2026-09-25"));
  assert.deepEqual(
    done.inserts.map((row) => [row.date, row.what, row.amount, row.posting.of]),
    [["2026-10-25", "Top-up", -rm(3300), "salary-4"]],
  );
  assert.equal(done.state, null);
  const after = applyEffects(facts, done);
  assert.equal(sourceOf(after).until, "2026-09-25");
  assert.equal(sourceOf(after).nextNatural, null);
  // poc.html's figures for the same stop.
  assert.equal(payMonth(after, 3).kept, rm(300));
  assert.equal(payMonth(after, 4).moneyIn, 0);
  assert.equal(payMonth(after, 4).free, 0);
  assert.equal(payMonth(after, 4).kept, -rm(2836));
  assert.equal(payMonth(after, 5).moneyIn, 0);
  assert.equal(payMonth(after, 5).kept, -rm(2030));
  assert.equal(today(after).limit, 0);
  assert.equal(shownStart(after.state, 5), "2026-11-25");
  assert.deepEqual(expectedRows(after.sources, after.state, "2026-11-01", "2027-11-01"), []);
  // The row itself stays.
  assert.equal(after.moneyIn.find((row) => row.id === "salary-4")?.amount, rm(3300));
});

test("stopping undoes what a row and its top-ups came to", () => {
  const raised = run(ainaCommands(), newAmount("2026-09-25", rm(3800)));
  const done = effects(raised, stop("2026-09-25"));
  assert.deepEqual(
    done.inserts.map((row) => [row.date, row.amount]),
    [["2026-10-25", -rm(3800)]],
  );
  assert.equal(payMonth(applyEffects(raised, done), 3).moneyIn, rm(3800));
});

test("stopped at the latest row, nothing needs undoing", () => {
  const done = effects(ainaCommands(), stop("2026-10-25"));
  assert.deepEqual(done.inserts, []);
  const after = applyEffects(ainaCommands(), done);
  assert.equal(payMonth(after, 4).moneyIn, rm(3300));
  assert.equal(today(after).limit, rm(21));
});

test("a moved row can be named by where it shows", () => {
  const base = ainaCommands();
  const facts: CommandFacts = {
    ...base,
    state: { ...AINA_STATE, moved: { "2026-09-25": "2026-09-28" } },
    moneyIn: base.moneyIn.map((row) => (row.id === "salary-3" ? { ...row, date: "2026-09-28" } : row)),
  };
  assert.equal(sourceOf(run(facts, stop("2026-09-28"))).until, "2026-09-25");
  assert.equal(sourceOf(run(facts, stop("2026-09-25"))).until, "2026-09-25");
});

test("a repeated stop is a no-op, and a stopped source can't stop on another date", () => {
  const stopped = run(ainaCommands(), stop("2026-09-25"));
  assert.deepEqual(effects(stopped, stop("2026-09-25")), NOTHING);
  assert.equal(refusal(stopped, stop("2026-08-25")), "Salary has stopped.");
});

test("it can only stop on a day it came in", () => {
  const facts = ainaCommands({ sources: [SALARY, TUTORING] });
  assert.equal(refusal(facts, stop("2026-09-30")), "Pick a day it came in.");
  assert.equal(refusal(facts, stop("2026-11-20", "tutoring")), "Tutoring hasn't come in yet.");
  assert.equal(refusal(facts, stop("2026-11-20", "nope")), "That money isn't here any more.");
});

// ---- a new day ----------------------------------------------------------------------------------------------------

test("a new day lands this calendar month if it's still ahead, else next month: poc.html's figures", () => {
  const facts = ainaCommands();
  const cases: [number | "last", string, number, number, number, number][] = [
    [20, "2026-11-20", 26, 1980, 1056, 50],
    [28, "2026-11-28", 34, 2330, 776, 0],
    [10, "2026-12-10", 46, 3630, 0, 0],
    ["last", "2026-11-30", 36, 2330, 776, 0],
    [31, "2026-11-30", 36, 2330, 776, 0],
  ];
  for (const [day, landing, length, commitments, free, limit] of cases) {
    const after = run(facts, newDay(day));
    assert.equal(shownStart(after.state, 5), landing, `new day ${day}`);
    assert.equal(sourceOf(after).day, day);
    assert.equal(sourceOf(after).nextNatural, landing);
    const month = payMonth(after, 4);
    assert.equal(month.length, length);
    assert.equal(month.commitments, rm(commitments));
    assert.equal(month.free, rm(free));
    assert.equal(today(after).limit, rm(limit));
    assert.equal(payMonth(after, 5).moneyIn, rm(3300));
    // Only what's ahead moves.
    assert.equal(shownStart(after.state, 4), "2026-10-25");
    assert.deepEqual(after.moneyIn, facts.moneyIn);
  }
});

test("a new day stores what the design says: the first start on it, and the pay month it follows", () => {
  const done = effects(ainaCommands(), newDay(10));
  assert.deepEqual(done.state?.paydays[1], {
    from: "2026-12-10",
    day: 10,
    sourceId: "salary",
    after: "2026-10-25",
    anchors: [],
  });
  assert.deepEqual(done.sources, [
    { op: "set", source: { ...SALARY, day: 10, nextNatural: "2026-12-10" }, nextDue: "2026-12-10" },
  ]);
});

test("a new day in a month its source has landed in waits for next month: no 3-day pay month", () => {
  const landed = tickTo(ainaCommands(), "2026-11-26");
  assert.equal(landed.moneyIn.at(-1)?.date, "2026-11-25");

  const later = run(landed, newDay(28));
  assert.equal(sourceOf(later).nextNatural, "2026-12-28");
  assert.deepEqual([payMonth(later, 5).from, payMonth(later, 5).to], ["2026-11-25", "2026-12-27"]);
  assert.equal(shownStart(later.state, 6), "2026-12-28");

  // Set on 26 Nov it follows 25 Nov. Set on 15 Nov the same day followed 25 Oct.
  const tenth = run(landed, newDay(10));
  assert.equal(tenth.state.paydays[1].after, "2026-11-25");
  assert.deepEqual([payMonth(tenth, 5).from, payMonth(tenth, 5).to], ["2026-11-25", "2026-12-09"]);
  assert.equal(run(ainaCommands(), newDay(10)).state.paydays[1].after, "2026-10-25");
});

test("a row due but not added yet counts as landed, and is still owed", () => {
  const dueNow = ainaCommands({ today: "2026-11-26" });
  const after = run(dueNow, newDay(28));
  assert.equal(shownStart(after.state, 6), "2026-12-28");
  assert.equal(sourceOf(after).nextNatural, "2026-11-25");
  assert.deepEqual(
    expectedRows(after.sources, after.state, "2026-11-25", "2026-12-28").map((row) => row.date),
    ["2026-11-25", "2026-12-28"],
  );
});

test("a side source's new day: this month only if it hasn't landed this month", () => {
  const aheadOfIt = (day: number) =>
    run(ainaCommands({ sources: [SALARY, TUTORING] }), newDay(day, "tutoring")).sources[1].nextNatural;
  assert.equal(aheadOfIt(28), "2026-11-28");
  assert.equal(aheadOfIt(10), "2026-12-10");
  assert.equal(aheadOfIt(15), "2026-12-15"); // Today isn't ahead.

  // It landed on 5 Nov, so a new day on the 20th waits for December. The prototype would pay it twice in November.
  const on5: RepeatSource = {
    ...TUTORING,
    day: 5,
    steps: [{ from: "2026-10-01", amount: rm(300) }],
    nextNatural: "2026-12-05",
  };
  const base = ainaCommands({ sources: [SALARY, on5] });
  const landed: CommandFacts = {
    ...base,
    moneyIn: [...base.moneyIn, { id: "t-nov", what: "Tutoring", amount: rm(300), date: "2026-11-05" }],
    postings: [
      ...base.postings,
      { recordId: "t-nov", sourceId: "tutoring", natural: "2026-11-05", kind: "repeat", of: null },
    ],
  };
  assert.equal(sourceOf(run(landed, newDay(20, "tutoring")), "tutoring").nextNatural, "2026-12-20");
});

test("a side source moves no boundary", () => {
  const facts = ainaCommands({ sources: [SALARY, TUTORING] });
  const done = effects(facts, newDay(15, "tutoring"));
  assert.equal(done.state, null);
  assert.deepEqual(done.patches, []);
  assert.equal(shownStart(applyEffects(facts, done).state, 5), "2026-11-25");
});

test("a side source's row that's due goes in first, on its old day, then the day changes", () => {
  const behind: RepeatSource = {
    ...TUTORING,
    day: 5,
    steps: [{ from: "2026-11-01", amount: rm(300) }],
    nextNatural: "2026-11-05",
  };
  const facts = ainaCommands({ sources: [SALARY, behind] });
  const done = effects(facts, newDay(20, "tutoring"));
  assert.deepEqual(
    done.inserts.map((row) => [row.date, row.what, row.amount, row.posting.natural, row.posting.kind]),
    [["2026-11-05", "Tutoring", rm(300), "2026-11-05", "repeat"]],
  );
  assert.equal(done.notices[0].kind, "row_added");
  const after = applyEffects(facts, done);
  assert.equal(sourceOf(after, "tutoring").nextNatural, "2026-12-20");
  assert.equal(payMonth(after, 4).moneyIn, rm(3600));
});

test("a source that hasn't started keeps its start through a new day", () => {
  const late: RepeatSource = {
    ...TUTORING,
    day: 28,
    steps: [{ from: "2027-01-01", amount: rm(300) }],
    nextNatural: "2027-01-28",
  };
  const after = run(ainaCommands({ sources: [SALARY, late] }), newDay(5, "tutoring"));
  assert.equal(sourceOf(after, "tutoring").nextNatural, "2027-01-05");
});

test("the same day again is a no-op", () => {
  const facts = ainaCommands();
  assert.deepEqual(effects(facts, newDay(25)), NOTHING);
  const changed = run(facts, newDay(20));
  assert.deepEqual(effects(changed, newDay(20)), NOTHING);
  assert.deepEqual(effects(changed, newDay(20), "claude"), NOTHING);
});

test("a new day that hasn't landed can be changed: one entry, and what it moved moves from where it was", () => {
  const plan = [
    { id: "plan-1", from: "2026-06-25", keep: 20 },
    { id: "plan-2", from: "2026-11-25", keep: 30 },
  ];
  const raised = run(ainaCommands({ plan }), newAmount("2026-11-25", rm(3800)));

  const first = run(raised, newDay(20));
  assert.deepEqual(first.state.paydays[1].anchors, [
    { ref: "step:salary:2026-11-20", was: "2026-11-25" },
    { ref: "plan:plan-2", was: "2026-11-25" },
  ]);

  const second = run(first, newDay(28));
  assert.equal(second.state.paydays.length, 2);
  assert.deepEqual(second.state.paydays[1], {
    from: "2026-11-28",
    day: 28,
    sourceId: "salary",
    after: "2026-10-25",
    anchors: [
      { ref: "step:salary:2026-11-28", was: "2026-11-25" },
      { ref: "plan:plan-2", was: "2026-11-25" },
    ],
  });
  assert.equal(sourceOf(second).steps[1].from, "2026-11-28");
  assert.equal(second.plan[1].from, "2026-11-28");

  // Back to the 25th needs no entry at all.
  const back = run(second, newDay(25));
  assert.deepEqual(back.state, raised.state);
  assert.equal(sourceOf(back).nextNatural, "2026-11-25");
  assert.deepEqual(sourceOf(back).steps, sourceOf(raised).steps);
  assert.deepEqual(back.plan, plan);
});

test("going back to the old day after its date has passed waits for the next one", () => {
  const moved = run(ainaCommands(), newDay(28));
  const later = { ...moved, today: "2026-11-26" };
  const after = run(later, newDay(25));
  // 25 Nov has gone, and no row landed on it. It doesn't reach back.
  assert.equal(shownStart(after.state, 4), "2026-10-25");
  assert.equal(shownStart(after.state, 5), "2026-12-25");
  assert.equal(sourceOf(after).nextNatural, "2026-12-25");
});

test("a landed new day stays, and another follows it", () => {
  const first = tickTo(run(ainaCommands(), newDay(20)), "2026-11-21");
  assert.equal(first.moneyIn.at(-1)?.date, "2026-11-20");
  const second = run(first, newDay(25));
  assert.equal(second.state.paydays.length, 3);
  assert.deepEqual(second.state.paydays[2].after, "2026-11-20");
  assert.equal(shownStart(second.state, 5), "2026-11-20");
  // It landed this month, so the 25th waits for December.
  assert.equal(shownStart(second.state, 6), "2026-12-25");
});

test("a new day drops the moves ahead, and keeps the month under way and those behind", () => {
  const moved = {
    "2026-09-25": "2026-09-27",
    "2026-10-25": "2026-10-23",
    "2026-11-25": "2026-11-28",
    "2026-12-25": "2026-12-27",
  };
  const facts = ainaCommands({ state: { ...AINA_STATE, moved } });
  const after = run(facts, newDay(20));
  assert.deepEqual(after.state.moved, { "2026-09-25": "2026-09-27", "2026-10-25": "2026-10-23" });
  // They stay dropped when the day goes back.
  assert.deepEqual(run(after, newDay(25)).state.moved, after.state.moved);
});

test("a new day's day is a day of the month", () => {
  const facts = ainaCommands();
  for (const day of [0, 32, 1.5, -1, Number.NaN]) assert.equal(refusal(facts, newDay(day)), "Pick a day of the month.");
});

test("a stopped source takes no new day", () => {
  assert.equal(refusal(run(ainaCommands(), stop("2026-10-25")), newDay(20)), "Salary has stopped.");
});

test("the first month's table: setup 15 Nov, new day 10, today 18 Nov", () => {
  const facts: CommandFacts = {
    ...firstMonth("2026-11-15"),
    postings: [{ recordId: "salary-0", sourceId: "salary", natural: "2026-10-25", kind: "repeat", of: null }],
  };
  const after = { ...run(facts, newDay(10)), today: "2026-11-18" };
  const n = today(after);
  assert.equal(n.free, rm(1016));
  assert.equal(n.length, 46);
  assert.equal(n.daysLeft, 22);
  assert.equal(n.limit, rm(25));
});

// ---- re-anchoring -------------------------------------------------------------------------------------------------

const RENT: CommitmentRow = { id: "rent", what: "Rent", amount: rm(750), day: 25, from: "2024-03-01", until: null };
const plans = (...rows: [string, number][]): PlanRow[] =>
  rows.map(([from, keep], i) => ({ id: `plan-${i + 1}`, from, keep }));

test("a From on another date was typed and stays: Rent 800 from 1 Jan keeps it, and 25 Dec still charges 750", () => {
  const rent800: CommitmentRow = { ...RENT, id: "rent-800", amount: rm(800), from: "2027-01-01" };
  const facts = ainaCommands({ commitments: [RENT, rent800] });
  const done = effects(facts, newDay(20));
  assert.deepEqual(done.patches, []);
  const after = applyEffects(facts, done);
  const christmas = payMonth(after, 6).days.find((day) => day.date === "2026-12-25");
  assert.deepEqual(
    christmas?.items.map((item) => [item.what, item.amount]),
    [["Rent", rm(750)]],
  );
});

test("a row whose move would pass its Until keeps both dates", () => {
  const short: CommitmentRow = { ...RENT, id: "rent-800", amount: rm(800), from: "2026-11-25", until: "2026-11-30" };
  const facts = ainaCommands({ commitments: [RENT, short] });
  assert.deepEqual(effects(facts, newDay(10)).patches, []);
  // New day 20 doesn't pass it.
  assert.deepEqual(effects(facts, newDay(20)).patches, [{ table: "commitments", id: "rent-800", from: "2026-11-20" }]);
  const after = run(facts, newDay(20));
  assert.equal(after.commitments[1].until, "2026-11-30");
});

test("the third start ahead stays the third", () => {
  const facts = ainaCommands({ plan: plans(["2026-06-25", 20], ["2027-01-25", 30]) });
  const twentieth = run(facts, newDay(20));
  assert.equal(twentieth.plan[1].from, "2027-01-20");
  assert.equal(payMonth(twentieth, 7).from, "2027-01-20");
  assert.equal(payMonth(twentieth, 7).keepPct, 30);
  assert.equal(payMonth(twentieth, 6).keepPct, 20);

  // 10 Dec, 10 Jan, 10 Feb.
  const tenth = run(facts, newDay(10));
  assert.equal(tenth.plan[1].from, "2027-02-10");
  assert.equal(payMonth(tenth, 7).from, "2027-02-10");
  assert.equal(payMonth(tenth, 7).keepPct, 30);
  assert.equal(payMonth(tenth, 6).keepPct, 20);
});

test("what counts from the pay month under way or before it stays", () => {
  const facts = ainaCommands({ plan: plans(["2026-06-25", 20], ["2026-10-25", 30]) });
  const done = effects(facts, newAmount("2026-10-25", rm(3800)));
  const raised = applyEffects(facts, done);
  const after = effects(raised, newDay(20));
  assert.deepEqual(after.patches, []);
  assert.deepEqual(after.state?.paydays[1].anchors, []);
});

test("re-anchoring reaches every source's steps", () => {
  const raised: RepeatSource = {
    ...TUTORING,
    steps: [
      { from: "2026-11-01", amount: rm(300) },
      { from: "2026-12-25", amount: rm(400) },
    ],
  };
  const facts = ainaCommands({ sources: [SALARY, raised] });
  const after = run(facts, newDay(20));
  assert.deepEqual(sourceOf(after, "tutoring").steps, [
    { from: "2026-11-01", amount: rm(300) },
    { from: "2026-12-20", amount: rm(400) },
  ]);
  // Its own day hasn't changed, so its next row hasn't.
  assert.equal(sourceOf(after, "tutoring").nextNatural, "2026-11-20");
});

test("moving the first step of a source that hasn't started moves its first row", () => {
  const late: RepeatSource = {
    ...TUTORING,
    day: 22,
    steps: [{ from: "2026-11-25", amount: rm(300) }],
    nextNatural: "2026-12-22",
  };
  const facts = ainaCommands({ sources: [SALARY, late] });
  const after = run(facts, newDay(20));
  assert.equal(sourceOf(after, "tutoring").steps[0].from, "2026-11-20");
  assert.equal(sourceOf(after, "tutoring").nextNatural, "2026-11-22");
});

test("a commitment on a moved month's shown start belongs to that month too", () => {
  const onShown: CommitmentRow = { ...RENT, id: "rent-800", amount: rm(800), from: "2026-11-28" };
  const facts = ainaCommands({
    state: { ...AINA_STATE, moved: { "2026-11-25": "2026-11-28" } },
    commitments: [RENT, onShown],
  });
  assert.deepEqual(effects(facts, newDay(20)).patches, [{ table: "commitments", id: "rent-800", from: "2026-11-20" }]);
});

test("a move can't land on or pass a typed row of its name: it keeps its dates", () => {
  const typed: CommitmentRow = { ...RENT, id: "typed", amount: rm(850), from: "2026-12-22" };
  const wheel: CommitmentRow = { ...RENT, id: "wheel", amount: rm(800), from: "2026-12-25" };
  assert.deepEqual(effects(ainaCommands({ commitments: [RENT, typed, wheel] }), newDay(20)).patches, []);

  // A different name is no neighbour.
  const other: CommitmentRow = { ...typed, what: "Phone" };
  assert.deepEqual(effects(ainaCommands({ commitments: [RENT, other, wheel] }), newDay(20)).patches, [
    { table: "commitments", id: "wheel", from: "2026-12-20" },
  ]);

  const landsOnFirst: RepeatSource = {
    ...TUTORING,
    nextNatural: "2026-12-20",
    steps: [
      { from: "2026-12-20", amount: rm(300) },
      { from: "2026-12-25", amount: rm(400) },
    ],
  };
  const after = run(ainaCommands({ sources: [SALARY, landsOnFirst] }), newDay(20));
  assert.deepEqual(sourceOf(after, "tutoring").steps, landsOnFirst.steps);
});

test("a new day counts a commitment that re-anchored the same as the months around it", () => {
  // Rent 800 from the next payday still starts with its pay month, whichever day that lands.
  const rent800: CommitmentRow = { ...RENT, id: "rent-800", amount: rm(800), day: 1, from: "2026-11-25" };
  const base = { ...RENT, day: 1 };
  const facts = ainaCommands({ commitments: [base, rent800] });
  const after = run(facts, newDay(20));
  assert.equal(after.commitments[1].from, "2026-11-20");
  assert.equal(payMonth(after, 5).commitments, rm(800));
});

test("re-anchors go out as patches, and a repeat writes none", () => {
  const facts = ainaCommands({ plan: plans(["2026-06-25", 20], ["2026-12-25", 30]) });
  const done = effects(facts, newDay(20));
  assert.deepEqual(done.patches, [{ table: "plan", id: "plan-2", from: "2026-12-20" }]);
  assert.deepEqual(effects(applyEffects(facts, done), newDay(20)), NOTHING);
});

// ---- who did it ---------------------------------------------------------------------------------------------------

test("each row the app adds posts a notice, under who asked", () => {
  const done = effects(ainaCommands(), newAmount("2026-09-25", rm(3800)));
  assert.deepEqual(
    done.notices,
    done.inserts.map((row) => ({ kind: "top_up_added", ref: row.ref, actor: "person" })),
  );
  assert.equal(new Set(done.inserts.map((row) => row.ref)).size, 2);
});

test("Claude's change also says what it changed", () => {
  const done = effects(ainaCommands(), newAmount("2026-11-25", rm(3800)), "claude");
  assert.deepEqual(done.notices, [{ kind: "claude_changed", what: "Salary", actor: "claude" }]);
  const late = effects(ainaCommands(), stop("2026-09-25"), "claude");
  assert.deepEqual(
    late.notices.map((notice) => notice.kind),
    ["top_up_added", "claude_changed"],
  );
});

test("a no-op posts nothing, whoever asked", () => {
  assert.deepEqual(effects(ainaCommands(), newAmount("2026-11-25", rm(3300)), "claude"), NOTHING);
});

test("a command leaves the facts it was given alone", () => {
  const facts = ainaCommands();
  const copy = structuredClone(facts);
  run(facts, newAmount("2026-09-25", rm(3800)));
  run(facts, stop("2026-09-25"));
  assert.deepEqual(facts, copy);
});
