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
import { payMonth, today } from "../src/money/values";
import { ainaCommands, AINA_STATE, rm, SALARY, tickTo } from "./money-fixtures";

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
