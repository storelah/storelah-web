// The Plan: what a person means to save each pay month, an amount (revision 10: never a share). It can't be backdated,
// and a row is fixed where it stands. A row from before revision 10 holds a share, which counts until it has an amount.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { CommandFacts, MoneyCommand } from "../src/money/commands";
import { payMonth, type PlanRow } from "../src/money/values";
import { ainaCommands, effects, firstMonth, NOTHING, refusal, rm, run } from "./money-fixtures";

const FIRST: PlanRow = { id: "plan-1", from: "2026-06-25", save: rm(254) };
const LATER: PlanRow = { id: "plan-2", from: "2027-01-25", save: rm(300) };

/** Aina's facts with her Plan in ringgit, as templates:upgrade leaves it. */
const saving = () => ainaCommands({ plan: [FIRST] });
const withLater = (over: Partial<PlanRow> = {}) => ainaCommands({ plan: [FIRST, { ...LATER, ...over }] });

const save = (from: string, ringgit: number): MoneyCommand => ({ kind: "changeSave", from, save: rm(ringgit) });

const fix = (id: string, ringgit: number, from?: string): MoneyCommand => ({
  kind: "fixPlan",
  id,
  save: rm(ringgit),
  ...(from ? { from } : {}),
});

const movedMonth = (facts: CommandFacts, natural: string, shown: string): CommandFacts => ({
  ...facts,
  state: { ...facts.state, moved: { ...facts.state.moved, [natural]: shown } },
});

test("your savings change from the next payday on, and the row before it stays", () => {
  const facts = saving();
  const done = effects(facts, save("2026-11-25", 300));
  assert.deepEqual(done, {
    ...NOTHING,
    inserts: [{ ref: done.inserts[0].ref, table: "plan", from: "2026-11-25", save: rm(300) }],
  });

  const after = run(facts, save("2026-11-25", 300));
  assert.equal(payMonth(after, 4).keepAmount, rm(254));
  assert.equal(payMonth(after, 4).free, rm(1016));
  assert.equal(payMonth(after, 5).keepAmount, rm(300));
  assert.equal(payMonth(after, 5).free, rm(970));
  // Its share is only words: RM 300 of the RM 1,270 left is 24%.
  assert.equal(payMonth(after, 5).keepPct, 24);
});

test("an amount stays the same however money in moves; never more than what's left", () => {
  const facts = saving();
  // September had RM 3,700 in and RM 1,850 out: still RM 254 saved, not a share of the RM 1,850 left.
  assert.deepEqual([payMonth(facts, 2).keepAmount, payMonth(facts, 2).free], [rm(254), rm(1850 - 254)]);
  // RM 5,000 asked of RM 1,270 left saves all of it, and leaves nothing to spend.
  const all = run(facts, save("2026-11-25", 5000));
  assert.deepEqual([payMonth(all, 5).keepAmount, payMonth(all, 5).free], [rm(1270), 0]);
  assert.equal(payMonth(run(facts, save("2026-11-25", 0)), 5).free, rm(1270));
});

test("a row from before revision 10 counts its share until it has an amount", () => {
  const legacy = ainaCommands({ plan: [{ id: "plan-1", from: "2026-06-25", keep: 20 }] });
  assert.deepEqual([payMonth(legacy, 2).keepAmount, payMonth(legacy, 4).keepAmount], [rm(370), rm(254)]);
  // Fixed, it takes the amount: the patch writes the amount alone, its share stays stored, and the amount counts.
  assert.deepEqual(effects(legacy, fix("plan-1", 254)), { ...NOTHING, patches: [{ table: "plan", id: "plan-1", save: rm(254) }] });
  assert.deepEqual(run(legacy, fix("plan-1", 254)).plan, [{ id: "plan-1", from: "2026-06-25", keep: 20, save: rm(254) }]);
  assert.equal(payMonth(run(legacy, fix("plan-1", 254)), 2).keepAmount, rm(254));
});

test("a Plan can't be backdated, and the wheel offers nothing else", () => {
  const facts = saving();
  assert.equal(refusal(facts, save("2026-10-25", 300)), "Your savings can only change from your next payday, 25 Nov.");
  assert.equal(refusal(facts, save("2026-08-25", 300)), "Your savings can only change from your next payday, 25 Nov.");
  assert.equal(refusal(facts, save("2026-11-26", 300)), "Pick a payday. The next one is 25 Nov.");
  assert.equal(refusal(facts, save("2027-05-25", 300)), "Pick a payday. The next one is 25 Nov.");
  assert.equal(effects(facts, save("2027-04-25", 300)).inserts.length, 1);
});

test("in a first month too, it counts from the next payday", () => {
  const facts: CommandFacts = { ...firstMonth("2026-11-15"), postings: [], trashed: { commitments: [], plan: [] } };
  assert.equal(refusal(facts, save("2026-10-25", 300)), "Your savings can only change from your next payday, 25 Nov.");
  assert.equal(payMonth(run(facts, save("2026-11-25", 300)), 1).keepAmount, rm(300));
});

test("already that amount on this date: nothing is written", () => {
  const facts = saving();
  assert.deepEqual(effects(facts, save("2026-11-25", 254)), NOTHING);
  const after = run(facts, save("2026-11-25", 300));
  assert.deepEqual(effects(after, save("2026-11-25", 300)), NOTHING);
  assert.deepEqual(effects(after, save("2026-12-25", 300)), NOTHING);
});

test("a date that already has a row has it replaced", () => {
  assert.deepEqual(effects(withLater(), save("2027-01-25", 400)), {
    ...NOTHING,
    patches: [{ table: "plan", id: "plan-2", save: rm(400) }],
  });
});

test("a change slotted before a later one runs until it", () => {
  const after = run(withLater(), save("2026-11-25", 250));
  assert.deepEqual(
    [4, 5, 6, 7, 8].map((pm) => payMonth(after, pm).keepAmount),
    [254, 250, 250, 300, 300].map(rm),
  );
});

test("a row goes by its pay month's natural date, asked by either date", () => {
  const facts = movedMonth(saving(), "2026-11-25", "2026-11-28");
  for (const from of ["2026-11-25", "2026-11-28"]) {
    const after = run(facts, save(from, 300));
    assert.equal(after.plan.at(-1)?.from, "2026-11-25");
    assert.equal(payMonth(after, 5).keepAmount, rm(300));
  }
});

test("a month moved later, whose natural date has gone, still hasn't begun", () => {
  const facts = movedMonth({ ...saving(), today: "2026-11-26" }, "2026-11-25", "2026-11-28");
  assert.equal(run(facts, save("2026-11-28", 300)).plan.at(-1)?.from, "2026-11-25");
});

test("an amount is whole sen, from nothing up", () => {
  const facts = saving();
  for (const sen of [-1, 12.5, Number.NaN, 100_000_01]) {
    const asked: MoneyCommand = { kind: "changeSave", from: "2026-11-25", save: sen };
    assert.equal(refusal(facts, asked), "Enter how much to save each month.");
    assert.equal(refusal(facts, { kind: "fixPlan", id: "plan-1", save: sen }), "Enter how much to save each month.");
  }
});

test("fixing a row that has started changes its amount where it stands", () => {
  const facts = saving();
  assert.deepEqual(effects(facts, fix("plan-1", 300)), {
    ...NOTHING,
    patches: [{ table: "plan", id: "plan-1", save: rm(300) }],
  });
  assert.equal(payMonth(run(facts, fix("plan-1", 300)), 2).keepAmount, rm(300));
  // Its date can come along, but it can't move.
  assert.equal(effects(facts, fix("plan-1", 300, "2026-06-25")).patches.length, 1);
  assert.equal(refusal(facts, fix("plan-1", 300, "2026-11-25")), "That row has started, so only its amount can change.");
});

test("fixing a row that hasn't started can move it on the wheel", () => {
  assert.deepEqual(effects(withLater(), fix("plan-2", 350, "2026-12-25")), {
    ...NOTHING,
    patches: [{ table: "plan", id: "plan-2", from: "2026-12-25", save: rm(350) }],
  });
  assert.equal(
    refusal(withLater(), fix("plan-2", 350, "2026-10-25")),
    "Your savings can only change from your next payday, 25 Nov.",
  );
  assert.equal(refusal(withLater(), fix("plan-2", 350, "2026-12-26")), "Pick a payday. The next one is 25 Nov.");
});

test("a fixed row can't land on another's date", () => {
  const facts = ainaCommands({ plan: [FIRST, LATER, { id: "plan-3", from: "2027-03-25", save: rm(400) }] });
  assert.equal(refusal(facts, fix("plan-2", 300, "2027-03-25")), "That date already has a row.");
});

test("a moved row goes by the natural date, and started goes by where its month shows", () => {
  const moved = movedMonth(withLater({ from: "2026-11-25" }), "2026-12-25", "2026-12-28");
  assert.equal(run(moved, fix("plan-2", 300, "2026-12-28")).plan[1].from, "2026-12-25");

  const started = movedMonth(withLater({ from: "2026-11-25" }), "2026-11-25", "2026-11-10");
  assert.equal(
    refusal(started, fix("plan-2", 300, "2026-12-25")),
    "That row has started, so only its amount can change.",
  );
  // Its own month, by where it shows, isn't a move.
  assert.deepEqual(effects(started, fix("plan-2", 300, "2026-11-10")), NOTHING);
});

test("a fix to what's there already writes nothing, and a row that's gone says so", () => {
  assert.deepEqual(effects(withLater(), fix("plan-2", 300)), NOTHING);
  assert.deepEqual(effects(withLater(), fix("plan-2", 300, "2027-01-25")), NOTHING);
  assert.equal(refusal(withLater(), fix("gone", 300)), "That row isn't here any more.");
});

test("a From a person fixes isn't put back when the payday change that moved it goes", () => {
  const stopped = run(withLater(), { kind: "stopSource", sourceId: "salary", last: "2026-10-25" });
  const added = run(stopped, {
    kind: "addSource",
    id: "job",
    name: "Job",
    amount: rm(4000),
    day: 10,
    from: "2026-12-01",
  });
  assert.equal(added.plan[1].from, "2027-02-10");

  // Fixed to the pay month before: it follows that one back, not the date it came from.
  const fixed = run(added, fix("plan-2", 300, "2027-01-10"));
  assert.equal(run(fixed, { kind: "removeSource", sourceId: "job" }).plan[1].from, "2026-12-25");

  // A new amount alone keeps what puts it back.
  const amountOnly = run(added, fix("plan-2", 350));
  assert.deepEqual(run(amountOnly, { kind: "removeSource", sourceId: "job" }).plan[1], {
    id: "plan-2",
    from: "2027-01-25",
    save: rm(350),
  });
});

test("a date a person picks on the wheel means that pay month, even one a payday change left a row on", () => {
  const facts = withLater({ from: "2027-01-01" });
  const newDay1 = run(facts, { kind: "newDay", sourceId: "salary", day: 1 });
  assert.equal(newDay1.plan[1].from, "2027-01-01");

  const away = run(newDay1, fix("plan-2", 300, "2027-02-01"));
  const fixed = run(away, fix("plan-2", 300, "2027-01-01"));
  assert.equal(run(fixed, { kind: "newDay", sourceId: "salary", day: 25 }).plan[1].from, "2026-12-25");
  // Left alone, it stays on its date.
  assert.equal(run(newDay1, { kind: "newDay", sourceId: "salary", day: 25 }).plan[1].from, "2027-01-01");
});

test("a row that starts today has started, and asking by its natural date isn't a move", () => {
  const onTheDay = { ...withLater({ from: "2026-11-25" }), today: "2026-11-25" };
  assert.equal(
    refusal(onTheDay, fix("plan-2", 300, "2026-12-25")),
    "That row has started, so only its amount can change.",
  );

  const started = movedMonth(withLater({ from: "2026-11-25" }), "2026-11-25", "2026-11-10");
  assert.deepEqual(effects(started, fix("plan-2", 350, "2026-11-25")), {
    ...NOTHING,
    patches: [{ table: "plan", id: "plan-2", save: rm(350) }],
  });
});

test("Claude's change to the Plan says so", () => {
  const claude = { kind: "claude_changed", what: "Plan", actor: "claude" };
  assert.deepEqual(effects(saving(), save("2026-11-25", 300), "claude").notices, [claude]);
  assert.deepEqual(effects(saving(), fix("plan-1", 250), "claude").notices, [claude]);
  assert.deepEqual(effects(saving(), save("2026-11-25", 254), "claude").notices, []);
});
