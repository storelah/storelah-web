import assert from "node:assert/strict";
import { test } from "node:test";

import { naturalStart, pmLength, shownStart, type EngineState } from "../src/money/calendar";
import {
  applyCommand,
  applyEffects,
  type Actor,
  type CommandFacts,
  type MoneyCommand,
  type MoneyEffects,
  type MoneyInInsert,
} from "../src/money/commands";
import { expectedRows, type RepeatSource } from "../src/money/schedule";
import { payMonth, today, type CommitmentRow, type PlanRow } from "../src/money/values";
import { addDays } from "../src/money/ymd";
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

const RENT: CommitmentRow = { id: "rent", what: "Rent", amount: rm(750), day: 25, from: "2024-03-01", until: null };
const RENT_800: CommitmentRow = { ...RENT, id: "rent-800", amount: rm(800), from: "2027-01-01" };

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

const NOTHING: MoneyEffects = {
  inserts: [],
  patches: [],
  deletes: [],
  restores: [],
  sources: [],
  state: null,
  notices: [],
};

/** The rows a command adds to Money in. */
const moneyRows = (done: MoneyEffects) => done.inserts.filter((row): row is MoneyInInsert => row.table === "moneyIn");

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

const addSource = (over: Partial<Extract<MoneyCommand, { kind: "addSource" }>> = {}): MoneyCommand => ({
  kind: "addSource",
  id: "tutoring",
  name: "Tutoring",
  amount: rm(300),
  day: 20,
  from: "2026-09-01",
  ...over,
});

const remove = (sourceId: string): MoneyCommand => ({ kind: "removeSource", sourceId });

/** A pay month's start moved: that month only, and a starter row already on it goes along. */
function moveStart(facts: CommandFacts, natural: string, shown: string): CommandFacts {
  const starters = facts.sources.filter((source) => source.startsPayMonth).map((source) => source.id);
  const rows = facts.postings
    .filter((p) => p.kind === "repeat" && p.natural === natural && starters.includes(p.sourceId))
    .map((p) => p.recordId);
  return {
    ...facts,
    state: { ...facts.state, moved: { ...facts.state.moved, [natural]: shown } },
    moneyIn: facts.moneyIn.map((row) => (rows.includes(row.id) ? { ...row, date: shown } : row)),
  };
}

// ---- a new amount -------------------------------------------------------------------------------------------------

test("a late raise adds a top-up on each passed row, and the rows stay", () => {
  const facts = ainaCommands();
  const done = effects(facts, newAmount("2026-09-25", rm(3800)));
  assert.deepEqual(
    moneyRows(done).map((row) => [
      row.date,
      row.what,
      row.amount,
      row.posting.natural,
      row.posting.kind,
      row.posting.of,
    ]),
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
  const [row] = moneyRows(effects(facts, newAmount("2026-10-25", rm(3800))));
  assert.equal(row.date, "2026-10-28");
  assert.equal(row.posting.natural, "2026-10-25");
});

test("a change slotted before a later one runs until it, and rows after keep the later amount", () => {
  const raised = run(ainaCommands(), newAmount("2026-09-25", rm(3800)));
  const done = effects(raised, newAmount("2026-08-25", rm(3500)));
  assert.deepEqual(
    moneyRows(done).map((row) => [row.date, row.amount]),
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
    moneyRows(done).map((row) => [row.date, row.amount, row.posting.of]),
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
    moneyRows(done).map((row) => row.amount),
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
    moneyRows(done).map((row) => [row.date, row.what, row.amount, row.posting.of]),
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
    moneyRows(done).map((row) => [row.date, row.amount]),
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

test("a salary doesn't come again days after the last one, in whichever month that fell", () => {
  const cases: [number | "last", string, number, string, number][] = [
    ["last", "2026-11-30", 1, "2027-01-01", 32],
    [28, "2026-11-29", 1, "2027-01-01", 34],
    [28, "2026-12-01", 3, "2027-01-03", 36],
    [25, "2026-11-26", 1, "2027-01-01", 37],
  ];
  for (const [day, on, next, landing, length] of cases) {
    const facts = day === 25 ? tickTo(ainaCommands(), on) : tickTo(run(ainaCommands(), newDay(day)), on);
    const after = run(facts, newDay(next));
    assert.equal(sourceOf(after).nextNatural, landing, `from the ${day} to the ${next}`);
    assert.equal(shownStart(after.state, 6), landing);
    assert.equal(pmLength(after.state, 5), length);
    assert.equal(payMonth(after, 5).moneyIn, rm(3300));
    assert.deepEqual(
      expectedRows(after.sources, after.state, addDays(on, 1), landing).map((row) => row.date),
      [landing],
    );
  }
});

test("the pay month under way after such a new day reads a normal Daily limit", () => {
  const facts = tickTo(run(ainaCommands(), newDay("last")), "2026-11-30");
  const n = today(run(facts, newDay(1)));
  assert.equal(n.length, 32);
  assert.equal(n.free, rm(1016));
  assert.equal(n.limit, rm(31.75));
});

test("half a month after the last row is near enough, and a day less waits a month", () => {
  const landed = tickTo(ainaCommands(), "2026-11-26");
  assert.equal(sourceOf(run(landed, newDay(10))).nextNatural, "2026-12-10");
  assert.equal(pmLength(run(landed, newDay(10)).state, 5), 15);
  assert.equal(sourceOf(run(landed, newDay(9))).nextNatural, "2027-01-09");
});

test("a row due but not added yet counts as the last row too", () => {
  const dueNow = ainaCommands({ today: "2026-11-26" });
  const after = run(dueNow, newDay(1));
  assert.equal(shownStart(after.state, 6), "2027-01-01");
  assert.equal(sourceOf(after).nextNatural, "2026-11-25");
  assert.deepEqual(
    expectedRows(after.sources, after.state, "2026-11-25", "2027-01-01").map((row) => row.date),
    ["2026-11-25", "2027-01-01"],
  );
});

test("a side source doesn't come again days after its last row either", () => {
  const cases: [number | "last", string, number, string][] = [
    ["last", "2026-11-30", 1, "2027-01-01"],
    [28, "2026-11-29", 1, "2027-01-01"],
    [28, "2026-12-01", 3, "2027-01-03"],
    [25, "2026-11-26", 1, "2027-01-01"],
  ];
  for (const [day, on, next, landing] of cases) {
    const facts = tickTo(run(ainaCommands(), addSource({ day, from: "2026-09-01" })), on);
    const after = run(facts, newDay(next, "tutoring"));
    assert.equal(sourceOf(after, "tutoring").nextNatural, landing, `from the ${day} to the ${next}`);
    assert.equal(after.state, facts.state);
  }
  // A row due but not added yet goes in first, and counts as its last row.
  const owed = ainaCommands({
    today: "2026-11-30",
    sources: [SALARY, { ...TUTORING, day: 28, nextNatural: "2026-11-28" }],
  });
  const done = effects(owed, newDay(1, "tutoring"));
  assert.deepEqual(
    moneyRows(done).map((row) => row.date),
    ["2026-11-28"],
  );
  assert.equal(sourceOf(applyEffects(owed, done), "tutoring").nextNatural, "2027-01-01");
});

test("a source with no row yet isn't held back: its first pay comes when it's due", () => {
  // Salary landed on 25 Nov and stopped. Job is new, and its own first row is 1 Dec.
  const stopped = run(tickTo(ainaCommands(), "2026-11-26"), stop("2026-11-25"));
  const after = run(stopped, addSource({ ...JOB, day: 1, from: "2026-12-01" }));
  assert.equal(sourceOf(after, "job").nextNatural, "2026-12-01");
  assert.equal(shownStart(after.state, 6), "2026-12-01");

  const fresh = run(ainaCommands({ today: "2026-11-26" }), addSource({ day: 1, from: "2026-12-01" }));
  assert.equal(sourceOf(fresh, "tutoring").nextNatural, "2026-12-01");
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
    moneyRows(done).map((row) => [row.date, row.what, row.amount, row.posting.natural, row.posting.kind]),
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

test("a new day that hasn't landed: what was put on its starts follows the next change", () => {
  const moved = run(ainaCommands(), newDay(27));
  const raised = run(moved, newAmount("2026-12-27", rm(3800)));
  const after = run(raised, newDay(16));
  assert.deepEqual(sourceOf(after).steps[1], { from: "2026-12-16", amount: rm(3800) });
  assert.deepEqual(after.state.paydays[1].anchors, [{ ref: "step:salary:2026-12-16", was: "2026-12-27" }]);
});

test("a new day that hasn't landed: a date typed under it stays, even on a start of the day it replaced", () => {
  const moved = run(ainaCommands(), newDay(27));
  const added = run(moved, addSource({ day: 22, from: "2026-11-25" }));
  assert.equal(sourceOf(added, "tutoring").nextNatural, "2026-12-22");
  const after = run(added, newDay(16));
  assert.equal(sourceOf(after, "tutoring").steps[0].from, "2026-11-25");
  assert.equal(sourceOf(after, "tutoring").nextNatural, "2026-12-22");
  // Nor when going back to that day.
  const back = run(added, newDay(25));
  assert.equal(sourceOf(back, "tutoring").steps[0].from, "2026-11-25");
});

test("a new day that hasn't landed: a row the next change can't move goes back to its own date", () => {
  const short: CommitmentRow = { ...RENT, id: "rent-800", amount: rm(800), from: "2026-11-25", until: "2026-11-30" };
  const moved = run(ainaCommands({ commitments: [RENT, short] }), newDay(28));
  assert.equal(moved.commitments[1].from, "2026-11-28");
  const after = run(moved, newDay(10));
  assert.equal(after.commitments[1].from, "2026-11-25");
  assert.deepEqual(after.state.paydays[1].anchors, [{ ref: "commitment:rent-800", was: "2026-11-25" }]);
});

test("a new day that hasn't landed: a row it couldn't move goes where the next change alone would take it", () => {
  const short: CommitmentRow = { ...RENT, id: "rent-800", amount: rm(800), from: "2026-11-25", until: "2026-11-30" };
  const facts = ainaCommands({ commitments: [RENT, short] });
  const kept = run(facts, newDay(10));
  assert.equal(kept.commitments[1].from, "2026-11-25");
  const after = run(kept, newDay(28));
  assert.equal(after.commitments[1].from, "2026-11-28");
  assert.deepEqual(after.state, run(facts, newDay(28)).state);
  // Taken back altogether, it has its dates and the state has nothing of it.
  assert.deepEqual(run(kept, newDay(25)).state, facts.state);
  assert.deepEqual(run(kept, newDay(25)).commitments, facts.commitments);
});

test("a new day that hasn't landed: a date typed under it stays through every change that replaces it", () => {
  const moved = run(ainaCommands({ commitments: [RENT] }), newDay(27));
  const typedUnder: CommitmentRow = { ...RENT_800, from: "2026-11-25" };
  const added: CommandFacts = { ...moved, commitments: [...moved.commitments, typedUnder] };
  const once = run(added, newDay(16));
  assert.equal(once.commitments[1].from, "2026-11-25");
  assert.equal(run(once, newDay(10)).commitments[1].from, "2026-11-25");
  assert.deepEqual(run(once, newDay(10)).state, run(added, newDay(10)).state);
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

test("a new day has landed where its month shows: moved earlier, it stays and the next one follows it", () => {
  const changed = run(ainaCommands(), newDay(10));
  const landed = tickTo(moveStart(changed, "2026-12-10", "2026-12-05"), "2026-12-08");
  assert.equal(landed.moneyIn.at(-1)?.date, "2026-12-05");

  const after = run(landed, newDay(20));
  assert.equal(after.state.paydays.length, 3);
  assert.equal(after.state.paydays[2].after, "2026-12-10");
  assert.deepEqual(
    [4, 5, 6].map((pm) => naturalStart(after.state, pm)),
    ["2026-10-25", "2026-12-10", "2027-01-20"],
  );
  assert.equal(shownStart(after.state, 5), "2026-12-05");
  // The pay months that have started stay as they were.
  assert.equal(pmLength(after.state, 4), 41);
  assert.equal(payMonth(after, 4).kept, -rm(586));
  assert.equal(pmLength(after.state, 5), 46);
  assert.equal(sourceOf(after).nextNatural, "2027-01-20");
});

test("a new day has landed where its month shows: moved later, the next one still replaces it", () => {
  const changed = run(ainaCommands(), newDay(20));
  const waiting = tickTo(moveStart(changed, "2026-11-20", "2026-11-23"), "2026-11-21");
  assert.equal(
    waiting.moneyIn.some((row) => row.date >= "2026-11-20"),
    false,
  );

  const after = run(waiting, newDay(28));
  assert.equal(after.state.paydays.length, 2);
  assert.equal(shownStart(after.state, 5), "2026-11-28");
  assert.equal(sourceOf(after).nextNatural, "2026-11-28");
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
    trashed: { commitments: [], plan: [] },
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

test("a row on the shown start of the month under way stays", () => {
  const rent800: CommitmentRow = { ...RENT, id: "rent-800", amount: rm(800), from: "2026-10-28" };
  const facts = ainaCommands({
    state: { ...AINA_STATE, moved: { "2026-10-25": "2026-10-28" } },
    commitments: [RENT, rent800],
  });
  assert.deepEqual(effects(facts, newDay(20)).patches, []);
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

test("a source's first date was typed, so a new day leaves it and its first row alone", () => {
  const late: RepeatSource = {
    ...TUTORING,
    day: 22,
    steps: [{ from: "2026-11-25", amount: rm(300) }],
    nextNatural: "2026-12-22",
  };
  const facts = ainaCommands({ sources: [SALARY, late] });
  const done = effects(facts, newDay(20));
  assert.deepEqual(done.state?.paydays[1].anchors, []);
  const after = applyEffects(facts, done);
  assert.deepEqual(sourceOf(after, "tutoring"), late);
});

test("a new starter's first date stays through its new day: poc.html's figures", () => {
  const stopped = run(ainaCommands(), stop("2026-10-25"));
  const added = run(stopped, addSource({ ...JOB, from: "2026-12-10" }));
  const after = run(added, newDay(20, "job"));
  assert.equal(sourceOf(after, "job").steps[0].from, "2026-12-10");
  assert.equal(sourceOf(after, "job").nextNatural, "2026-12-20");
  assert.deepEqual([payMonth(after, 4).from, payMonth(after, 4).to], ["2026-10-25", "2026-11-19"]);
  assert.equal(payMonth(after, 4).moneyIn, rm(3300));
  assert.deepEqual([payMonth(after, 5).from, payMonth(after, 5).to], ["2026-11-20", "2026-12-19"]);
  assert.equal(payMonth(after, 5).moneyIn, 0);
  assert.equal(payMonth(after, 6).from, "2026-12-20");
  assert.equal(payMonth(after, 6).moneyIn, rm(4000));
  assert.deepEqual(
    expectedRows(after.sources, after.state, "2026-11-16", "2026-12-31").map((row) => [row.date, row.amount]),
    [["2026-12-20", rm(4000)]],
  );
});

test("a side source's first date stays through a new day, and its first row with it: poc.html's figures", () => {
  const added = run(ainaCommands(), addSource({ day: 28, from: "2026-11-25" }));
  assert.equal(sourceOf(added, "tutoring").nextNatural, "2026-11-28");
  const after = run(added, newDay(30));
  assert.equal(sourceOf(after, "tutoring").steps[0].from, "2026-11-25");
  assert.equal(sourceOf(after, "tutoring").nextNatural, "2026-11-28");
  const under = payMonth(after, 4);
  assert.deepEqual([under.from, under.to], ["2026-10-25", "2026-11-29"]);
  assert.equal(under.moneyIn, rm(3300));
  assert.equal(under.moneyInShown, rm(3600));
  assert.deepEqual(
    expectedRows(after.sources, after.state, "2026-11-16", "2026-12-31")
      .filter((row) => row.sourceId === "tutoring")
      .map((row) => row.date),
    ["2026-11-28", "2026-12-28"],
  );
  assert.equal(payMonth(after, 5).from, "2026-11-30");
  assert.equal(payMonth(after, 5).moneyIn, rm(3600));
});

test("a first date on a start stays when that start goes: removing a starter leaves it", () => {
  const typed: RepeatSource = {
    ...TUTORING,
    day: 15,
    steps: [{ from: "2026-12-10", amount: rm(300) }],
    nextNatural: "2026-12-15",
  };
  const stopped = run(ainaCommands({ sources: [SALARY, typed] }), stop("2026-10-25"));
  const removed = run(run(stopped, addSource(JOB)), remove("job"));
  assert.deepEqual(sourceOf(removed, "tutoring"), typed);
});

test("a later step can't land on or pass a first date, even one on a start, since that one stays", () => {
  // 25 Nov shows on 20 Dec, so 20 Dec is a start ahead. New day 16 would take 25 Dec to 16 Dec, before the source starts.
  const raised: RepeatSource = {
    ...TUTORING,
    steps: [
      { from: "2026-12-20", amount: rm(300) },
      { from: "2026-12-25", amount: rm(400) },
    ],
    nextNatural: "2026-12-20",
  };
  const facts = ainaCommands({
    sources: [SALARY, raised],
    state: { ...AINA_STATE, moved: { "2026-11-25": "2026-12-20" } },
  });
  const after = run(facts, newDay(16));
  assert.deepEqual(sourceOf(after, "tutoring").steps, raised.steps);
});

test("a later step moving leaves alone the first row of a source that hasn't started", () => {
  const late: RepeatSource = {
    ...TUTORING,
    day: 1,
    steps: [{ from: "2026-12-07", amount: rm(300) }],
    nextNatural: "2027-01-01",
  };
  const start = tickTo(ainaCommands({ sources: [SALARY, late] }), "2026-12-18");
  const raised = run(start, newAmount("2026-12-25", rm(400), "tutoring"));
  // 15 Dec has gone, so its first row is 15 Jan.
  const pushed = run(raised, newDay(15, "tutoring"));
  assert.equal(sourceOf(pushed, "tutoring").nextNatural, "2027-01-15");
  const moneyIn = payMonth(pushed, 5).moneyIn;

  const moved = run(pushed, newDay(20));
  assert.equal(sourceOf(moved, "tutoring").steps[1].from, "2026-12-20");
  assert.equal(sourceOf(moved, "tutoring").nextNatural, "2027-01-15");
  assert.equal(payMonth(moved, 5).moneyIn, moneyIn);

  // A new starter moves it the same way, and removing that starter puts the step back alone.
  const stopped = run(pushed, stop("2026-11-25"));
  const added = run(stopped, addSource({ id: "job", name: "Job", amount: rm(4000), day: 20, from: "2027-01-01" }));
  assert.equal(sourceOf(added, "tutoring").steps[1].from, "2026-12-20");
  assert.equal(sourceOf(added, "tutoring").nextNatural, "2027-01-15");
  const removed = run(added, remove("job"));
  assert.equal(sourceOf(removed, "tutoring").steps[1].from, "2026-12-25");
  assert.equal(sourceOf(removed, "tutoring").nextNatural, "2027-01-15");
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

test("a From already passed stays, though its month was moved later and hasn't begun", () => {
  const tutoring: RepeatSource = {
    ...TUTORING,
    day: 25,
    steps: [
      { from: "2026-11-01", amount: rm(200) },
      { from: "2026-11-25", amount: rm(300) },
    ],
    nextNatural: "2026-11-25",
  };
  const gym: CommitmentRow = { id: "gym", what: "Gym", amount: rm(100), day: 25, from: "2026-11-25", until: null };
  const facts = tickTo(
    moveStart(
      ainaCommands({
        sources: [SALARY, tutoring],
        commitments: [RENT, gym],
        plan: plans(["2026-06-25", 20], ["2026-11-25", 30]),
      }),
      "2026-11-25",
      "2026-11-28",
    ),
    "2026-11-26",
  );
  // Its row has landed on 25 Nov. Salary's hasn't, since that month starts on 28 Nov.
  assert.equal(payMonth(facts, 4).moneyIn, rm(3600));

  const done = effects(facts, newDay(20));
  assert.deepEqual(done.inserts, []);
  assert.deepEqual(done.patches, []);
  const after = applyEffects(facts, done);
  assert.deepEqual(sourceOf(after, "tutoring").steps, tutoring.steps);
  assert.equal(shownStart(after.state, 5), "2026-12-20");
  assert.equal(payMonth(after, 4).moneyIn, rm(3600));
  const paid = payMonth(after, 4).days.find((day) => day.date === "2026-11-25");
  assert.ok(paid?.items.some((item) => item.what === "Gym"));
  // Left there, it still counts from the same pay month.
  assert.equal(payMonth(after, 4).keepPct, 20);
  assert.equal(payMonth(after, 5).keepPct, 30);
});

test("a From a replaced new day put on a date now gone stays, and doesn't go back to where it was", () => {
  // Its row landed on 20 Nov at RM 400, where the new day put the step. That month shows on 23 Nov, so the new day can still
  // be replaced. Going back to 25 Nov would take RM 100 off a row that has landed.
  const landed: RepeatSource = {
    ...TUTORING,
    steps: [
      { from: "2026-11-01", amount: rm(300) },
      { from: "2026-11-25", amount: rm(400) },
    ],
  };
  const changed = run(ainaCommands({ sources: [SALARY, landed] }), newDay(20));
  assert.equal(sourceOf(changed, "tutoring").steps[1].from, "2026-11-20");
  const today21 = tickTo(moveStart(changed, "2026-11-20", "2026-11-23"), "2026-11-21");
  assert.equal(today21.moneyIn.at(-1)?.what, "Tutoring");
  assert.equal(today21.moneyIn.at(-1)?.amount, rm(400));
  const done = effects(today21, newDay(27));
  assert.deepEqual(done.inserts, []);
  const after = applyEffects(today21, done);
  assert.equal(after.state.paydays.length, 2);
  assert.equal(sourceOf(after, "tutoring").steps[1].from, "2026-11-20");
  assert.equal(sourceOf(after, "tutoring").nextNatural, "2026-12-20");
});

test("a From on where that month shows is still ahead, so it moves with the month", () => {
  const facts = tickTo(
    moveStart(ainaCommands({ plan: plans(["2026-06-25", 20], ["2026-11-28", 30]) }), "2026-11-25", "2026-11-28"),
    "2026-11-26",
  );
  assert.deepEqual(effects(facts, newDay(20)).patches, [{ table: "plan", id: "plan-2", from: "2026-12-20" }]);
});

test("a typed From on a new day's start stays when that new day is taken back: 25 Dec still charges 750", () => {
  const facts = ainaCommands({ commitments: [RENT, RENT_800] });
  const moved = run(facts, newDay(1));
  // It's on the 1st's second start ahead, but it was typed.
  assert.equal(shownStart(moved.state, 6), "2027-01-01");
  assert.deepEqual(moved.commitments, facts.commitments);
  assert.deepEqual(moved.state.paydays[1].anchors, [{ ref: "commitment:rent-800", was: "2027-01-01" }]);

  const back = run(moved, newDay(25));
  assert.deepEqual(back.state, facts.state);
  assert.deepEqual(back.commitments, facts.commitments);
  const christmas = payMonth(back, 6).days.find((day) => day.date === "2026-12-25");
  assert.equal(christmas?.items.find((item) => item.what === "Rent")?.amount, rm(750));
});

test("a typed From on a starter's start stays when that starter is removed", () => {
  const stopped = run(ainaCommands({ commitments: [RENT, RENT_800] }), stop("2026-10-25"));
  const added = run(stopped, addSource({ ...JOB, day: 1 }));
  assert.equal(naturalStart(added.state, 6), "2027-01-01");
  const removed = run(added, remove("job"));
  assert.deepEqual(removed.state, stopped.state);
  assert.deepEqual(removed.commitments, stopped.commitments);
});

test("adding a starter then removing it leaves every date as it was", () => {
  for (const day of [1, 3, 5, 10, 16, 20, 24, 28, 30, 31, "last"] as const) {
    const facts = ainaCommands({
      sources: [
        SALARY,
        {
          ...TUTORING,
          steps: [
            { from: "2026-11-01", amount: rm(300) },
            { from: "2027-02-25", amount: rm(400) },
          ],
        },
      ],
      plan: plans(["2026-06-25", 20], ["2026-12-25", 30]),
    });
    const stopped = run(facts, stop("2026-10-25"));
    const job = { ...JOB, day, from: "2026-12-01" };
    const typedOn = naturalStart(run(stopped, addSource(job)).state, 6);
    const typed: CommitmentRow = { ...RENT, id: "typed", what: "Gym", from: typedOn };
    const withTyped = { ...stopped, commitments: [RENT, typed] };
    const removed = run(run(withTyped, addSource(job)), remove("job"));
    assert.deepEqual(removed.state, stopped.state, `on the ${day}: state`);
    assert.deepEqual(removed.commitments, withTyped.commitments, `on the ${day}: commitments`);
    assert.deepEqual(removed.plan, stopped.plan, `on the ${day}: Plan`);
    assert.deepEqual(removed.sources, stopped.sources, `on the ${day}: sources`);
  }
});

test("the bug 7 sample keeps nothing before January through a new day taken back", () => {
  const late: RepeatSource = {
    ...TUTORING,
    day: 28,
    steps: [{ from: "2027-01-01", amount: rm(300) }],
    nextNatural: "2027-01-28",
  };
  const back = run(run(ainaCommands({ sources: [SALARY, late] }), newDay(1)), newDay(25));
  assert.deepEqual(sourceOf(back, "tutoring"), late);
  assert.deepEqual(
    expectedRows(back.sources, back.state, "2026-11-16", "2027-01-31")
      .filter((row) => row.sourceId === "tutoring")
      .map((row) => row.date),
    ["2027-01-28"],
  );
});

test("a first row isn't a month late for a new day that came between: poc.html's figures", () => {
  const onThird: RepeatSource = {
    ...TUTORING,
    day: 3,
    steps: [{ from: "2027-01-01", amount: rm(300) }],
    nextNatural: "2027-01-03",
  };
  const facts = ainaCommands({ sources: [SALARY, onThird] });
  const alone = run(facts, newDay(5));
  const between = run(run(facts, newDay(1)), newDay(5));
  assert.equal(sourceOf(alone, "tutoring").nextNatural, "2027-01-03");
  assert.deepEqual(sourceOf(between, "tutoring"), sourceOf(alone, "tutoring"));
});

test("new day X then new day Y gives what new day Y alone gives", () => {
  const days: (number | "last")[] = [1, 3, 5, 10, 16, 20, 24, 28, 30, 31, "last"];
  // Typed dates that happen to fall on X's starts, there before X comes.
  const startOf = (day: number | "last", pm: number) => naturalStart(run(ainaCommands(), newDay(day)).state, pm);
  for (const x of days) {
    for (const y of days) {
      const facts = ainaCommands({
        sources: [
          SALARY,
          {
            ...TUTORING,
            steps: [
              { from: "2026-11-01", amount: rm(300) },
              { from: "2027-02-25", amount: rm(400) },
            ],
          },
        ],
        commitments: [
          RENT,
          { ...RENT, id: "typed", what: "Gym", from: startOf(x, 6) },
          // A move would pass its Until, for some days.
          { ...RENT, id: "short", what: "Phone", from: "2026-11-25", until: "2026-11-30" },
          // A typed row of its name is in the way, for some days.
          { ...RENT, id: "wheel", what: "PTPTN", from: "2027-01-25" },
          { ...RENT, id: "blocker", what: "PTPTN", amount: rm(100), from: "2027-01-22" },
        ],
        plan: plans(["2026-06-25", 20], ["2026-12-25", 30], [startOf(x, 8), 40]),
      });
      const alone = run(facts, newDay(y));
      const between = run(run(facts, newDay(x)), newDay(y));
      assert.deepEqual(between.commitments, alone.commitments, `${x} then ${y}: commitments`);
      assert.deepEqual(between.plan, alone.plan, `${x} then ${y}: Plan`);
      assert.deepEqual(between.sources, alone.sources, `${x} then ${y}: sources`);
      assert.deepEqual(between.state, alone.state, `${x} then ${y}: state`);
    }
  }
});

test("a typed From stays through every change after the new day that left it there, landed or not", () => {
  const facts = ainaCommands({ commitments: [RENT, RENT_800] });
  const landed = tickTo(run(facts, newDay(1)), "2026-12-05");
  assert.equal(landed.moneyIn.at(-1)?.date, "2026-12-01");
  const next = run(landed, newDay(5));
  assert.equal(next.state.paydays.length, 3);
  assert.equal(naturalStart(next.state, 6), "2027-01-05");
  assert.equal(next.commitments[1].from, "2027-01-01");
});

test("a date typed under a new day, on a start of it, still moves with that start", () => {
  const moved = run(ainaCommands({ commitments: [RENT] }), newDay(1));
  const typedUnder: CommandFacts = { ...moved, commitments: [...moved.commitments, RENT_800] };
  const after = run(typedUnder, newDay(5));
  assert.equal(after.commitments[1].from, "2027-01-05");
});

test("a row left on a start stays in the way of one that would move past it", () => {
  const typed: CommitmentRow = { ...RENT, id: "typed", amount: rm(850), from: "2026-12-20" };
  const changed = run(ainaCommands({ commitments: [RENT, typed] }), newDay(20));
  const moved = moveStart(changed, "2026-12-20", "2026-12-24");
  const wheel: CommitmentRow = { ...RENT, id: "wheel", amount: rm(800), from: "2026-12-24" };
  const after = run({ ...moved, commitments: [...moved.commitments, wheel] }, newDay(16));
  assert.equal(after.commitments[1].from, "2026-12-20");
  assert.equal(after.commitments[2].from, "2026-12-24");
});

test("a date on a start that stays the same isn't taken for typed: it still means that pay month", () => {
  // The 31st and Last day have the same starts, so going from one to the other moves nothing.
  const onLast = run(ainaCommands(), newDay(31));
  const planned: CommandFacts = { ...onLast, plan: plans(["2026-06-25", 20], ["2026-12-31", 30]) };
  const same = run(planned, newDay("last"));
  assert.equal(same.plan[1].from, "2026-12-31");
  assert.deepEqual(same.state.paydays[1].anchors, []);
  assert.equal(run(same, newDay(20)).plan[1].from, "2026-12-20");
});

test("a typed date stays typed through a new day on the same starts", () => {
  const rent: CommitmentRow = { ...RENT_800, from: "2026-12-31" };
  const facts = ainaCommands({ commitments: [RENT, rent] });
  const after = run(run(run(facts, newDay(31)), newDay("last")), newDay(20));
  assert.equal(after.commitments[1].from, "2026-12-31");
});

test("a From that isn't a real date can't send the walk on forever", () => {
  const junk: CommitmentRow = { ...RENT, id: "junk", from: "zzz" };
  assert.deepEqual(effects(ainaCommands({ commitments: [RENT, junk] }), newDay(20)).patches, []);
});

test("re-anchors go out as patches, and a repeat writes none", () => {
  const facts = ainaCommands({ plan: plans(["2026-06-25", 20], ["2026-12-25", 30]) });
  const done = effects(facts, newDay(20));
  assert.deepEqual(done.patches, [{ table: "plan", id: "plan-2", from: "2026-12-20" }]);
  assert.deepEqual(effects(applyEffects(facts, done), newDay(20)), NOTHING);
});

// ---- add another --------------------------------------------------------------------------------------------------

test("a source from a date already passed adds its rows: poc.html's figures", () => {
  const facts = ainaCommands();
  const done = effects(facts, addSource({ from: "2026-09-01" }));
  assert.deepEqual(
    moneyRows(done).map((row) => [row.date, row.what, row.amount, row.posting.natural, row.posting.kind]),
    [
      ["2026-09-20", "Tutoring", rm(300), "2026-09-20", "repeat"],
      ["2026-10-20", "Tutoring", rm(300), "2026-10-20", "repeat"],
    ],
  );
  assert.deepEqual(
    done.notices.map((notice) => notice.kind),
    ["row_added", "row_added"],
  );
  assert.equal(done.state, null);
  const after = applyEffects(facts, done);
  const source = sourceOf(after, "tutoring");
  assert.equal(source.startsPayMonth, false);
  assert.equal(source.nextNatural, "2026-11-20");
  assert.equal(payMonth(after, 3).moneyIn, rm(3600));
  assert.equal(payMonth(after, 3).kept, rm(600));
  assert.equal(payMonth(after, 4).moneyIn, rm(3300));
  assert.equal(payMonth(after, 4).moneyInShown, rm(3600));
  assert.equal(today(after).limit, rm(21));
  assert.equal(payMonth(after, 5).moneyIn, rm(3600));
  assert.equal(payMonth(after, 5).free, rm(1256));
  assert.equal(payMonth(after, 5).kept, rm(1570));
});

test("a source landing today adds its row today", () => {
  const after = run(ainaCommands(), addSource({ day: 15, from: "2026-11-15" }));
  assert.equal(after.moneyIn.at(-1)?.date, "2026-11-15");
  assert.equal(sourceOf(after, "tutoring").nextNatural, "2026-12-15");
  assert.equal(payMonth(after, 4).moneyIn, rm(3600));
  assert.equal(payMonth(after, 4).kept, rm(764));
  assert.equal(today(after).limit, rm(45));
});

test("a source that starts later adds nothing yet", () => {
  const done = effects(ainaCommands(), addSource({ day: 28, from: "2027-01-01" }));
  assert.deepEqual(done.inserts, []);
  assert.deepEqual(done.sources, [
    {
      op: "set",
      source: {
        id: "tutoring",
        name: "Tutoring",
        day: 28,
        startsPayMonth: false,
        steps: [{ from: "2027-01-01", amount: rm(300) }],
        until: null,
        nextNatural: "2027-01-28",
      },
      nextDue: "2027-01-28",
    },
  ]);
});

test("each source has its own rows, and only the starter starts a pay month", () => {
  const after = tickTo(run(ainaCommands(), addSource({ day: 15, from: "2026-11-01" })), "2026-12-20");
  assert.equal(shownStart(after.state, 5), "2026-11-25");
  assert.equal(shownStart(after.state, 6), "2026-12-25");
  assert.equal(pmLength(after.state, 4), 31);
  const landed = after.moneyIn.filter((row) => row.date > "2026-11-01").map((row) => `${row.date} ${row.what}`);
  assert.deepEqual(landed.sort(), ["2026-11-15 Tutoring", "2026-11-25 Salary", "2026-12-15 Tutoring"]);
});

test("a name that's already active is refused, whatever its case or spaces", () => {
  const facts = ainaCommands();
  const clash = "You already have Salary. Tap it to change the amount.";
  assert.equal(refusal(facts, addSource({ name: "Salary" })), clash);
  assert.equal(refusal(facts, addSource({ name: "  salary " })), clash);
  // A stopped one's name is free again.
  const stopped = run(facts, stop("2026-10-25"));
  assert.ok(applyCommand(stopped, addSource({ name: "Salary" }), "person").ok);
});

test("the same source asked for again writes nothing", () => {
  const after = run(ainaCommands(), addSource({ from: "2027-01-01" }));
  assert.deepEqual(effects(after, addSource({ id: "another-id", from: "2027-01-01" })), NOTHING);
  // The same name with anything else is the clash.
  assert.match(refusal(after, addSource({ id: "another-id", from: "2027-02-01" })), /You already have Tutoring/);
  assert.match(
    refusal(after, addSource({ id: "another-id", from: "2027-01-01", amount: rm(350) })),
    /You already have/,
  );
});

test("a source's words, in the prototype's order", () => {
  const facts = ainaCommands();
  assert.equal(refusal(facts, addSource({ name: "   " })), "Say what it is.");
  assert.equal(refusal(facts, addSource({ amount: 0 })), "Enter an amount in ringgit.");
  assert.equal(refusal(facts, addSource({ amount: Number.NaN })), "Enter an amount in ringgit.");
  assert.equal(refusal(facts, addSource({ amount: 99 })), "Enter an amount in ringgit.");
  assert.equal(refusal(facts, addSource({ amount: rm(100000) + 1 })), "No more than RM 100,000 a month.");
  assert.equal(refusal(facts, addSource({ from: "" })), "Pick the day it starts.");
  assert.equal(refusal(facts, addSource({ from: "2026-02-30" })), "Pick the day it starts.");
  assert.equal(refusal(facts, addSource({ day: 32 })), "Pick a day of the month.");
  assert.equal(refusal(facts, addSource({ id: "salary" })), "That money is already here.");
});

test("a source can't start before the first pay month", () => {
  const first: CommandFacts = { ...firstMonth("2026-11-15"), postings: [], trashed: { commitments: [], plan: [] } };
  assert.equal(refusal(first, addSource({ from: "2026-10-24" })), "Pick 25 Oct or later.");
  assert.ok(applyCommand(first, addSource({ from: "2026-10-25" }), "person").ok);
  assert.equal(refusal(ainaCommands(), addSource({ from: "2026-06-24" })), "Pick 25 Jun or later.");
  // Where the first month shows.
  const moved: CommandFacts = { ...first, state: { ...first.state, moved: { "2026-10-25": "2026-10-28" } } };
  assert.equal(refusal(moved, addSource({ from: "2026-10-27" })), "Pick 28 Oct or later.");
});

// ---- a new starter ------------------------------------------------------------------------------------------------

const JOB = { id: "job", name: "Job", amount: rm(4000), day: 10, from: "2026-12-01" };

test("with no active starter, a new source starts pay months: poc.html's figures", () => {
  const stopped = run(ainaCommands(), stop("2026-10-25"));
  const done = effects(stopped, addSource(JOB));
  assert.deepEqual(done.state?.paydays[1], {
    from: "2026-12-10",
    day: 10,
    sourceId: "job",
    after: "2026-10-25",
    anchors: [],
  });
  const after = applyEffects(stopped, done);
  assert.equal(sourceOf(after, "job").startsPayMonth, true);
  assert.equal(sourceOf(after, "job").nextNatural, "2026-12-10");
  assert.equal(pmLength(after.state, 4), 46);
  assert.equal(payMonth(after, 4).moneyIn, rm(3300));
  assert.equal(payMonth(after, 4).commitments, rm(3630));
  assert.equal(payMonth(after, 4).kept, -rm(1136));
  const next = payMonth(after, 5);
  assert.deepEqual([next.from, next.to], ["2026-12-10", "2027-01-09"]);
  assert.equal(next.moneyIn, rm(4000));
  assert.equal(next.free, rm(1576));
  assert.equal(next.kept, rm(1970));
  // The stopped one's rows are history, and it stays what it was: at most one active starter.
  assert.equal(sourceOf(after).startsPayMonth, true);
  assert.deepEqual(sourceOf(after), sourceOf(stopped));
  assert.equal(after.sources.filter((source) => source.startsPayMonth && !source.until).length, 1);
});

test("with a starter in place, a new source is a side source", () => {
  const done = effects(ainaCommands(), addSource({ ...JOB, day: 10 }));
  assert.equal(done.state, null);
  assert.deepEqual(done.patches, []);
});

test("a new starter from a date already passed adds rows on its own day: poc.html's figures", () => {
  const stopped = run(ainaCommands(), stop("2026-10-25"));
  const after = run(stopped, addSource({ ...JOB, from: "2026-10-01" }));
  assert.deepEqual(
    after.moneyIn.filter((row) => row.what === "Job").map((row) => row.date),
    ["2026-10-10", "2026-11-10"],
  );
  assert.equal(sourceOf(after, "job").nextNatural, "2026-12-10");
  assert.equal(payMonth(after, 3).moneyIn, rm(7300));
  assert.equal(payMonth(after, 3).kept, rm(4300));
  assert.equal(payMonth(after, 4).moneyIn, rm(7300));
  assert.equal(payMonth(after, 4).free, rm(2936));
  assert.equal(payMonth(after, 4).kept, rm(2864));
  assert.equal(payMonth(after, 5).moneyIn, rm(4000));
});

test("a new starter on the day already in force changes no boundary: poc.html's figures", () => {
  const stopped = run(ainaCommands(), stop("2026-10-25"));
  const after = run(stopped, addSource({ ...JOB, day: 25 }));
  assert.deepEqual(after.state, stopped.state);
  assert.equal(sourceOf(after, "job").nextNatural, "2026-12-25");
  assert.equal(payMonth(after, 5).moneyIn, 0);
  assert.equal(payMonth(after, 5).kept, -rm(2030));
  assert.equal(payMonth(after, 6).moneyIn, rm(4000));
});

test("a new starter that lands later still moves the starts ahead: poc.html's figures", () => {
  const stopped = run(ainaCommands(), stop("2026-10-25"));
  const after = run(stopped, addSource({ ...JOB, day: 20, from: "2027-01-01" }));
  assert.equal(pmLength(after.state, 4), 26);
  assert.equal(shownStart(after.state, 5), "2026-11-20");
  assert.equal(sourceOf(after, "job").nextNatural, "2027-01-20");
  assert.equal(payMonth(after, 4).free, rm(1056));
  assert.equal(today(after).limit, rm(50));
  assert.equal(payMonth(after, 5).moneyIn, 0);
  assert.equal(payMonth(after, 6).moneyIn, 0);
  assert.equal(payMonth(after, 7).moneyIn, rm(4000));
  assert.equal(payMonth(after, 7).kept, rm(2150));
});

test("a new day on a starter with rows on its old day invents no row on a start already behind it", () => {
  const stopped = run(ainaCommands(), stop("2026-08-25"));
  const added = run(stopped, addSource({ ...JOB, day: 18, from: "2026-07-29" }));
  assert.deepEqual(
    added.moneyIn.filter((row) => row.what === "Job").map((row) => row.date),
    ["2026-08-18", "2026-09-18", "2026-10-18"],
  );
  const after = run(added, newDay(12, "job"));
  assert.equal(sourceOf(after, "job").nextNatural, "2026-12-12");
  assert.deepEqual(expectedRows(after.sources, after.state, "2026-08-01", "2026-12-11"), []);
  assert.equal(payMonth(after, 4).moneyIn, 0);
});

test("a new starter's own start was typed, so it stays", () => {
  const stopped = run(ainaCommands(), stop("2026-10-25"));
  const after = run(stopped, addSource({ ...JOB, from: "2026-11-25" }));
  assert.equal(sourceOf(after, "job").steps[0].from, "2026-11-25");
  assert.equal(sourceOf(after, "job").nextNatural, "2026-12-10");
});

test("a new starter's first date never lands before the pay month under way", () => {
  // Under way since 22 Oct, moved from 25 Oct. The 24th this month is behind its natural start.
  const base = ainaCommands({ today: "2026-10-23", state: { ...AINA_STATE, moved: { "2026-10-25": "2026-10-22" } } });
  const moved: CommandFacts = {
    ...base,
    moneyIn: base.moneyIn.map((row) => (row.id === "salary-4" ? { ...row, date: "2026-10-22" } : row)),
  };
  const stopped = run(moved, stop("2026-10-22"));
  const after = run(stopped, addSource({ ...JOB, day: 24 }));
  assert.equal(after.state.paydays[1].from, "2026-11-24");
  assert.equal(shownStart(after.state, 4), "2026-10-22");
  assert.equal(shownStart(after.state, 5), "2026-11-24");
});

test("a source can't start past the last day the dates reach, so the walk to it can't go on forever", () => {
  const stopped = run(ainaCommands(), stop("2026-10-25"));
  for (const from of ["9999-01-01", "9999-12-31"]) {
    assert.equal(refusal(stopped, addSource({ ...JOB, from })), "Pick the day it starts.");
    assert.equal(refusal(ainaCommands(), addSource({ from })), "Pick the day it starts.");
  }
  assert.equal(sourceOf(run(stopped, addSource({ ...JOB, from: "9998-12-31" })), "job").nextNatural, null);
  assert.equal(sourceOf(run(ainaCommands(), addSource({ from: "9998-12-31" })), "tutoring").nextNatural, "9999-01-20");
});

test("a new starter's first row skips the start of a month under way that was moved earlier", () => {
  const landed = tickTo(moveStart(ainaCommands(), "2026-11-25", "2026-11-20"), "2026-11-22");
  assert.equal(landed.moneyIn.at(-1)?.date, "2026-11-20");
  const stopped = run(landed, stop("2026-11-20"));
  const before = today(stopped);

  for (const from of ["2026-11-23", "2026-11-25", "2026-12-01"]) {
    const done = effects(stopped, addSource({ ...JOB, from }));
    assert.deepEqual(done.inserts, []);
    const after = applyEffects(stopped, done);
    assert.equal(sourceOf(after, "job").nextNatural, "2026-12-10");
    assert.equal(after.state.paydays[1].after, "2026-11-25");
    const later = tickTo(after, "2026-11-23");
    assert.equal(today(later).moneyIn, before.moneyIn);
    assert.equal(today(later).moneyIn, rm(3300));
  }
  // The pay month now ends on 9 Dec: RM 3,300 in, RM 1,650 of commitments, 20% kept, over 18 days.
  const after = run(stopped, addSource({ ...JOB, from: "2026-11-23" }));
  assert.equal(pmLength(after.state, 5), 20);
  assert.equal(today(after).free, rm(1320));
  assert.equal(today(after).limit, rm(73.33));
});

test("a new starter's re-anchoring: starts ahead become 10 Dec, 10 Jan, 10 Feb, and removing it puts them back", () => {
  const facts = ainaCommands({ plan: plans(["2026-06-25", 20], ["2027-01-25", 30]) });
  const stopped = run(facts, stop("2026-10-25"));
  const added = run(stopped, addSource(JOB));
  assert.equal(added.plan[1].from, "2027-02-10");
  assert.equal(payMonth(added, 7).from, "2027-02-10");
  assert.equal(payMonth(added, 7).keepPct, 30);
  assert.deepEqual(added.state.paydays[1].anchors, [{ ref: "plan:plan-2", was: "2027-01-25" }]);

  const removed = run(added, remove("job"));
  assert.equal(removed.plan[1].from, "2027-01-25");
  assert.equal(payMonth(removed, 7).from, "2027-01-25");
  assert.deepEqual(removed.state, stopped.state);
});

test("removing a starter: what was put on its starts goes to the same pay month's old start", () => {
  const stopped = run(ainaCommands(), stop("2026-10-25"));
  const added = run(stopped, addSource(JOB));
  const planned: CommandFacts = {
    ...added,
    plan: [...added.plan, { id: "plan-2", from: "2027-01-10", keep: 30 }],
  };
  assert.equal(payMonth(planned, 6).from, "2027-01-10");
  const removed = run(planned, remove("job"));
  assert.equal(removed.plan[1].from, "2026-12-25");
  assert.equal(payMonth(removed, 6).keepPct, 30);
});

test("a new starter replaces a stopped Salary's new day that hasn't landed, and removing it brings that back", () => {
  const facts = ainaCommands({ plan: plans(["2026-06-25", 20], ["2027-01-25", 30]) });
  const moved = run(facts, newDay(20));
  assert.equal(moved.plan[1].from, "2027-01-20");
  const stopped = run(moved, stop("2026-10-25"));
  const added = run(stopped, addSource(JOB));
  assert.equal(shownStart(added.state, 5), "2026-12-10");
  assert.equal(added.plan[1].from, "2027-02-10");
  assert.equal(added.state.paydays.at(-1)?.anchors[0].was, "2027-01-20");

  const removed = run(added, remove("job"));
  assert.equal(shownStart(removed.state, 5), "2026-11-20");
  assert.equal(removed.plan[1].from, "2027-01-20");
  assert.deepEqual(removed.state, stopped.state);
});

test("a new day on a starter that hasn't landed replaces its entry, and removal still clears it all", () => {
  const facts = ainaCommands({ plan: plans(["2026-06-25", 20], ["2027-01-25", 30]) });
  const stopped = run(facts, stop("2026-10-25"));
  const added = run(stopped, addSource(JOB));
  const again = run(added, newDay(20, "job"));
  assert.equal(again.state.paydays.length, 2);
  assert.equal(again.state.paydays[1].from, "2026-11-20");
  assert.equal(again.plan[1].from, "2027-01-20");
  assert.deepEqual(again.state.paydays[1].anchors, [{ ref: "plan:plan-2", was: "2027-01-25" }]);
  assert.equal(sourceOf(again, "job").nextNatural, "2026-12-20");
  assert.equal(run(again, remove("job")).plan[1].from, "2027-01-25");
});

test("removal undoes changes that landed, newest first, for a starter whose first row is still to come", () => {
  const facts = ainaCommands({ plan: plans(["2026-06-25", 20], ["2027-03-25", 30]) });
  const stopped = run(facts, stop("2026-10-25"));
  const added = run(stopped, addSource({ ...JOB, day: 20, from: "2027-06-01" }));
  assert.equal(added.plan[1].from, "2027-03-20");
  const later = run({ ...added, today: "2026-11-25" }, newDay(5, "job"));
  assert.equal(later.state.paydays.length, 3);
  const removed = run(later, remove("job"));
  assert.equal(removed.plan[1].from, "2027-03-25");
  assert.deepEqual(removed.state, stopped.state);
});

test("removal: a row its changes moved twice goes back to its first date, even with a typed row in the way", () => {
  const rent800: CommitmentRow = { ...RENT, id: "rent-800", amount: rm(800), from: "2027-03-25" };
  const stopped = run(ainaCommands({ commitments: [RENT, rent800] }), stop("2026-10-25"));
  const added = run(stopped, addSource({ ...JOB, day: 20, from: "2027-06-01" }));
  assert.equal(added.commitments[1].from, "2027-03-20");
  const twice = run({ ...added, today: "2026-11-25" }, newDay(5, "job"));
  assert.equal(twice.commitments[1].from, "2027-03-05");
  const typed: CommitmentRow = { ...RENT, id: "typed", amount: rm(850), from: "2027-03-10" };
  const removed = run({ ...twice, commitments: [...twice.commitments, typed] }, remove("job"));
  assert.equal(removed.commitments[1].from, "2027-03-25");
});

test("removal: a row on one of its starts goes to that pay month's old start, even if that month has begun", () => {
  const stopped = run(ainaCommands(), stop("2026-10-25"));
  const added = run(stopped, addSource({ ...JOB, day: 20, from: "2027-06-01" }));
  const planned: CommandFacts = {
    ...added,
    today: "2027-01-10",
    plan: [...added.plan, { id: "plan-2", from: "2026-12-20", keep: 30 }],
  };
  assert.equal(payMonth(planned, 6).keepPct, 30);
  const removed = run(planned, remove("job"));
  assert.equal(removed.plan[1].from, "2026-12-25");
  assert.equal(payMonth(removed, 6).keepPct, 30);
});

test("removal: a From already passed stays, though the month on it was moved later and hasn't begun", () => {
  const typed: RepeatSource = {
    ...TUTORING,
    steps: [
      { from: "2026-11-01", amount: rm(200) },
      { from: "2026-11-20", amount: rm(300) },
    ],
    nextNatural: "2026-11-20",
  };
  const stopped = run(ainaCommands({ sources: [SALARY, typed] }), stop("2026-10-25"));
  const added = run(stopped, addSource({ ...JOB, day: 20, from: "2026-11-20" }));
  assert.equal(naturalStart(added.state, 5), "2026-11-20");
  const landed = tickTo(moveStart(added, "2026-11-20", "2026-11-23"), "2026-11-21");
  assert.equal(landed.moneyIn.at(-1)?.what, "Tutoring");

  const done = effects(landed, remove("job"));
  assert.deepEqual(done.inserts, []);
  const after = applyEffects(landed, done);
  assert.deepEqual(sourceOf(after, "tutoring").steps, typed.steps);
  assert.equal(shownStart(after.state, 5), "2026-11-25");
});

// ---- removing a source that never came in --------------------------------------------------------------------------

test("a source that hasn't come in can be removed", () => {
  const facts = ainaCommands({ sources: [SALARY, TUTORING] });
  const done = effects(facts, remove("tutoring"));
  assert.deepEqual(done.sources, [{ op: "delete", id: "tutoring" }]);
  assert.equal(done.state, null);
  const after = applyEffects(facts, done);
  assert.deepEqual(after.sources, [SALARY]);
  assert.equal(payMonth(after, 5).moneyIn, rm(3300));
});

test("a source that has come in can only stop", () => {
  assert.equal(refusal(ainaCommands(), remove("salary")), "Salary has come in already. Say when it stopped instead.");
});

test("removed already, a repeat is a no-op", () => {
  assert.deepEqual(effects(ainaCommands(), remove("nope")), NOTHING);
  assert.deepEqual(effects(ainaCommands(), remove("nope"), "claude"), NOTHING);
});

test("a removal that puts a step back over a passed row adds its top-up, so row + its top-ups = step", () => {
  const raised: RepeatSource = {
    ...TUTORING,
    day: 28,
    nextNatural: "2026-11-28",
    steps: [
      { from: "2026-11-01", amount: rm(300) },
      { from: "2026-11-25", amount: rm(400) },
    ],
  };
  const stopped = run(ainaCommands({ sources: [SALARY, raised] }), stop("2026-10-25"));
  const added = run(stopped, addSource(JOB));
  assert.equal(sourceOf(added, "tutoring").steps[1].from, "2026-12-10");
  const landed = tickTo(added, "2026-12-05");
  assert.equal(landed.moneyIn.find((row) => row.what === "Tutoring")?.amount, rm(300));

  const done = effects(landed, remove("job"));
  assert.deepEqual(
    moneyRows(done).map((row) => [row.date, row.amount]),
    [["2026-11-28", rm(100)]],
  );
  const after = applyEffects(landed, done);
  assert.equal(sourceOf(after, "tutoring").steps[1].from, "2026-11-25");
  assert.equal(sourceOf(after, "tutoring").nextNatural, "2026-12-28");
});

test("Claude's add and remove say what they changed", () => {
  const added = effects(ainaCommands(), addSource({ from: "2027-01-01" }), "claude");
  assert.deepEqual(added.notices, [{ kind: "claude_changed", what: "Tutoring", actor: "claude" }]);
  const facts = ainaCommands({ sources: [SALARY, TUTORING] });
  assert.deepEqual(effects(facts, remove("tutoring"), "claude").notices, [
    { kind: "claude_changed", what: "Tutoring", actor: "claude" },
  ]);
});

// ---- who did it ---------------------------------------------------------------------------------------------------

test("each row the app adds posts a notice, under who asked", () => {
  const done = effects(ainaCommands(), newAmount("2026-09-25", rm(3800)));
  assert.deepEqual(
    done.notices,
    moneyRows(done).map((row) => ({ kind: "top_up_added", ref: row.ref, actor: "person" })),
  );
  assert.equal(new Set(moneyRows(done).map((row) => row.ref)).size, 2);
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
  run(facts, newDay(20));
  run(facts, addSource());
  assert.deepEqual(facts, copy);
});
