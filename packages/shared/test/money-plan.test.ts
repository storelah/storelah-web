// The Plan: what a person means to keep. It can't be backdated, and a row is fixed where it stands.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { CommandFacts, MoneyCommand } from "../src/money/commands";
import { payMonth, type PlanRow } from "../src/money/values";
import { ainaCommands, effects, firstMonth, NOTHING, refusal, rm, run } from "./money-fixtures";

const FIRST: PlanRow = { id: "plan-1", from: "2026-06-25", keep: 20 };
const LATER: PlanRow = { id: "plan-2", from: "2027-01-25", keep: 30 };

const withLater = (over: Partial<PlanRow> = {}) => ainaCommands({ plan: [FIRST, { ...LATER, ...over }] });

const keep = (from: string, share: number): MoneyCommand => ({ kind: "changeKeep", from, keep: share });

const fix = (id: string, share: number, from?: string): MoneyCommand => ({
  kind: "fixPlan",
  id,
  keep: share,
  ...(from ? { from } : {}),
});

const movedMonth = (facts: CommandFacts, natural: string, shown: string): CommandFacts => ({
  ...facts,
  state: { ...facts.state, moved: { ...facts.state.moved, [natural]: shown } },
});

test("what you keep changes from the next payday on, and the row before it stays", () => {
  const facts = ainaCommands();
  const done = effects(facts, keep("2026-11-25", 30));
  assert.deepEqual(done, {
    ...NOTHING,
    inserts: [{ ref: done.inserts[0].ref, table: "plan", from: "2026-11-25", keep: 30 }],
  });

  const after = run(facts, keep("2026-11-25", 30));
  assert.equal(payMonth(after, 4).keepPct, 20);
  assert.equal(payMonth(after, 4).free, rm(1016));
  assert.equal(payMonth(after, 5).keepPct, 30);
  assert.equal(payMonth(after, 5).free, rm(889));
});

test("a Plan can't be backdated, and the wheel offers nothing else", () => {
  const facts = ainaCommands();
  assert.equal(refusal(facts, keep("2026-10-25", 30)), "What you keep can only change from your next payday, 25 Nov.");
  assert.equal(refusal(facts, keep("2026-08-25", 30)), "What you keep can only change from your next payday, 25 Nov.");
  assert.equal(refusal(facts, keep("2026-11-26", 30)), "Pick a payday. The next one is 25 Nov.");
  assert.equal(refusal(facts, keep("2027-05-25", 30)), "Pick a payday. The next one is 25 Nov.");
  assert.equal(effects(facts, keep("2027-04-25", 30)).inserts.length, 1);
});

test("in a first month too, it counts from the next payday", () => {
  const facts: CommandFacts = { ...firstMonth("2026-11-15"), postings: [], trashed: { commitments: [], plan: [] } };
  assert.equal(refusal(facts, keep("2026-10-25", 30)), "What you keep can only change from your next payday, 25 Nov.");
  assert.equal(payMonth(run(facts, keep("2026-11-25", 30)), 1).keepPct, 30);
});

test("already that share on this date: nothing is written", () => {
  const facts = ainaCommands();
  assert.deepEqual(effects(facts, keep("2026-11-25", 20)), NOTHING);
  const after = run(facts, keep("2026-11-25", 30));
  assert.deepEqual(effects(after, keep("2026-11-25", 30)), NOTHING);
  assert.deepEqual(effects(after, keep("2026-12-25", 30)), NOTHING);
});

test("a date that already has a row has it replaced", () => {
  assert.deepEqual(effects(withLater(), keep("2027-01-25", 40)), {
    ...NOTHING,
    patches: [{ table: "plan", id: "plan-2", keep: 40 }],
  });
});

test("a change slotted before a later one runs until it", () => {
  const after = run(withLater(), keep("2026-11-25", 25));
  assert.deepEqual(
    [4, 5, 6, 7, 8].map((pm) => payMonth(after, pm).keepPct),
    [20, 25, 25, 30, 30],
  );
});

test("a row goes by its pay month's natural date, asked by either date", () => {
  const facts = movedMonth(ainaCommands(), "2026-11-25", "2026-11-28");
  for (const from of ["2026-11-25", "2026-11-28"]) {
    const after = run(facts, keep(from, 30));
    assert.equal(after.plan.at(-1)?.from, "2026-11-25");
    assert.equal(payMonth(after, 5).keepPct, 30);
  }
});

test("a month moved later, whose natural date has gone, still hasn't begun", () => {
  const facts = movedMonth({ ...ainaCommands(), today: "2026-11-26" }, "2026-11-25", "2026-11-28");
  assert.equal(run(facts, keep("2026-11-28", 30)).plan.at(-1)?.from, "2026-11-25");
});

test("a share is a whole percent, from 0 to 100", () => {
  const facts = ainaCommands();
  for (const share of [-1, 101, 12.5, Number.NaN]) {
    assert.equal(refusal(facts, keep("2026-11-25", share)), "Pick how much to keep, from 0% to 100%.");
    assert.equal(refusal(facts, fix("plan-1", share)), "Pick how much to keep, from 0% to 100%.");
  }
  assert.equal(payMonth(run(facts, keep("2026-11-25", 0)), 5).free, rm(1270));
  assert.equal(payMonth(run(facts, keep("2026-11-25", 100)), 5).free, 0);
});

test("fixing a row that has started changes its share where it stands", () => {
  const facts = ainaCommands();
  assert.deepEqual(effects(facts, fix("plan-1", 25)), {
    ...NOTHING,
    patches: [{ table: "plan", id: "plan-1", keep: 25 }],
  });
  assert.equal(payMonth(run(facts, fix("plan-1", 25)), 2).keepPct, 25);
  // Its date can come along, but it can't move.
  assert.equal(effects(facts, fix("plan-1", 25, "2026-06-25")).patches.length, 1);
  assert.equal(refusal(facts, fix("plan-1", 25, "2026-11-25")), "That row has started, so only its share can change.");
});

test("fixing a row that hasn't started can move it on the wheel", () => {
  assert.deepEqual(effects(withLater(), fix("plan-2", 35, "2026-12-25")), {
    ...NOTHING,
    patches: [{ table: "plan", id: "plan-2", from: "2026-12-25", keep: 35 }],
  });
  assert.equal(
    refusal(withLater(), fix("plan-2", 35, "2026-10-25")),
    "What you keep can only change from your next payday, 25 Nov.",
  );
  assert.equal(refusal(withLater(), fix("plan-2", 35, "2026-12-26")), "Pick a payday. The next one is 25 Nov.");
});

test("a fixed row can't land on another's date", () => {
  const facts = ainaCommands({ plan: [FIRST, LATER, { id: "plan-3", from: "2027-03-25", keep: 40 }] });
  assert.equal(refusal(facts, fix("plan-2", 30, "2027-03-25")), "That date already has a row.");
});

test("a moved row goes by the natural date, and started goes by where its month shows", () => {
  const moved = movedMonth(withLater({ from: "2026-11-25" }), "2026-12-25", "2026-12-28");
  assert.equal(run(moved, fix("plan-2", 30, "2026-12-28")).plan[1].from, "2026-12-25");

  const started = movedMonth(withLater({ from: "2026-11-25" }), "2026-11-25", "2026-11-10");
  assert.equal(
    refusal(started, fix("plan-2", 30, "2026-12-25")),
    "That row has started, so only its share can change.",
  );
  // Its own month, by where it shows, isn't a move.
  assert.deepEqual(effects(started, fix("plan-2", 30, "2026-11-10")), NOTHING);
});

test("a fix to what's there already writes nothing, and a row that's gone says so", () => {
  assert.deepEqual(effects(withLater(), fix("plan-2", 30)), NOTHING);
  assert.deepEqual(effects(withLater(), fix("plan-2", 30, "2027-01-25")), NOTHING);
  assert.equal(refusal(withLater(), fix("gone", 30)), "That row isn't here any more.");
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
  const fixed = run(added, fix("plan-2", 30, "2027-01-10"));
  assert.equal(run(fixed, { kind: "removeSource", sourceId: "job" }).plan[1].from, "2026-12-25");

  // A new share alone keeps what puts it back.
  const shareOnly = run(added, fix("plan-2", 35));
  assert.deepEqual(run(shareOnly, { kind: "removeSource", sourceId: "job" }).plan[1], {
    id: "plan-2",
    from: "2027-01-25",
    keep: 35,
  });
});

test("a date a person picks on the wheel means that pay month, even one a payday change left a row on", () => {
  const facts = withLater({ from: "2027-01-01" });
  const newDay1 = run(facts, { kind: "newDay", sourceId: "salary", day: 1 });
  assert.equal(newDay1.plan[1].from, "2027-01-01");

  const away = run(newDay1, fix("plan-2", 30, "2027-02-01"));
  const fixed = run(away, fix("plan-2", 30, "2027-01-01"));
  assert.equal(run(fixed, { kind: "newDay", sourceId: "salary", day: 25 }).plan[1].from, "2026-12-25");
  // Left alone, it stays on its date.
  assert.equal(run(newDay1, { kind: "newDay", sourceId: "salary", day: 25 }).plan[1].from, "2027-01-01");
});

test("a row that starts today has started, and asking by its natural date isn't a move", () => {
  const onTheDay = { ...withLater({ from: "2026-11-25" }), today: "2026-11-25" };
  assert.equal(
    refusal(onTheDay, fix("plan-2", 30, "2026-12-25")),
    "That row has started, so only its share can change.",
  );

  const started = movedMonth(withLater({ from: "2026-11-25" }), "2026-11-25", "2026-11-10");
  assert.deepEqual(effects(started, fix("plan-2", 35, "2026-11-25")), {
    ...NOTHING,
    patches: [{ table: "plan", id: "plan-2", keep: 35 }],
  });
});

test("Claude's change to the Plan says so", () => {
  const claude = { kind: "claude_changed", what: "Plan", actor: "claude" };
  assert.deepEqual(effects(ainaCommands(), keep("2026-11-25", 30), "claude").notices, [claude]);
  assert.deepEqual(effects(ainaCommands(), fix("plan-1", 25), "claude").notices, [claude]);
  assert.deepEqual(effects(ainaCommands(), keep("2026-11-25", 20), "claude").notices, []);
});
