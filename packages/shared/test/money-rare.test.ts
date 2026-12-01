// The seven rare combinations that misbehave in poc.html and must be right here (template-foundation.md, section 4).
import assert from "node:assert/strict";
import { test } from "node:test";

import { naturalStart, pmOf } from "../src/money/calendar";
import { applyCommand, applyEffects, moveBounds, type CommandFacts, type MoneyCommand } from "../src/money/commands";
import { amountOn, expectedRows, type RepeatSource } from "../src/money/schedule";
import { payMonth } from "../src/money/values";
import { ainaCommands, firstMonth, refusal, rm, run, SALARY, tickTo } from "./money-fixtures";

test("bug 1: a future Change or Plan row on an old natural start belongs to its pay month", () => {
  const facts = ainaCommands({
    plan: [
      { id: "plan-1", from: "2026-06-25", keep: 20 },
      { id: "plan-2", from: "2026-11-25", keep: 30 },
    ],
  });
  const raised = run(facts, { kind: "newAmount", sourceId: "salary", from: "2026-11-25", amount: rm(3800) });
  const after = run(raised, { kind: "newDay", sourceId: "salary", day: 20 });

  // The 20 Nov row is 3,800: the prototype paid the old amount once.
  assert.deepEqual(
    expectedRows(after.sources, after.state, "2026-11-20", "2026-11-20").map((row) => [row.date, row.amount]),
    [["2026-11-20", rm(3800)]],
  );
  const landed = tickTo(after, "2026-11-20");
  assert.equal(landed.moneyIn.find((row) => row.date === "2026-11-20")?.amount, rm(3800));

  // The Plan row likewise applies from 20 Nov.
  assert.equal(after.plan[1].from, "2026-11-20");
  const month = payMonth(after, 5);
  assert.equal(month.from, "2026-11-20");
  assert.equal(month.keepPct, 30);
  assert.equal(month.moneyIn, rm(3800));
  assert.equal(payMonth(after, 4).keepPct, 20);
});

test("bug 3: removing from a date ends the row the day before, and takes the later rows of its name", () => {
  const facts = ainaCommands({
    commitments: [
      { id: "rent", what: "Rent", amount: rm(750), day: 25, from: "2024-03-01", until: null },
      { id: "rent-800", what: "Rent", amount: rm(800), day: 25, from: "2027-01-01", until: null },
    ],
  });
  const result = applyCommand(
    facts,
    { kind: "changeCommitments", from: "2026-11-25", rows: [], removed: ["Rent"], ends: [] },
    "person",
  );
  assert.ok(result.ok);
  // Both in the one result, so one transaction.
  assert.deepEqual(result.effects.patches, [{ table: "commitments", id: "rent", until: "2026-11-24" }]);
  assert.deepEqual(result.effects.deletes, [{ table: "commitments", id: "rent-800" }]);

  const after = applyEffects(facts, result.effects);
  assert.equal(payMonth(after, 4).commitments, rm(750));
  // No Rent in Dec or Jan: the prototype brought it back at the later row.
  for (const pm of [5, 6, 7, 8]) assert.equal(payMonth(after, pm).commitments, 0);
});

test("bug 4: an end before a row's start, added or changed in the same edit, refuses the whole edit", () => {
  const facts = ainaCommands({
    commitments: [{ id: "rent", what: "Rent", amount: rm(750), day: 25, from: "2024-03-01", until: null }],
  });
  const edit = (from: string): MoneyCommand => ({
    kind: "changeCommitments",
    from,
    rows: [{ what: "Rent", amount: rm(800), day: 25 }],
    removed: [],
    ends: [{ what: "Rent", until: "2026-11-30" }],
  });

  // From 25 Dec: nothing written.
  assert.deepEqual(applyCommand(facts, edit("2026-12-25"), "person"), {
    ok: false,
    refusal: "It can't end before it starts.",
  });

  // From 25 Nov: From 25 Nov, Until 30 Nov.
  const after = run(facts, edit("2026-11-25"));
  const row = after.commitments.at(-1);
  assert.deepEqual([row?.amount, row?.from, row?.until], [rm(800), "2026-11-25", "2026-11-30"]);
  assert.equal(payMonth(after, 5).commitments, rm(800));
  assert.equal(payMonth(after, 6).commitments, 0);
  assert.deepEqual(payMonth(after, 6).ended, ["Rent ended 30 Nov"]);
  for (const r of after.commitments) assert.ok(!r.until || r.until >= r.from, `${r.what} ends before it starts`);

  // A change past an end already there is the same: the wheel stops at the earliest until.
  const myvi = { id: "myvi", what: "Myvi loan", amount: rm(550), day: 5, from: "2020-04-01", until: "2027-03-31" };
  assert.deepEqual(
    applyCommand(
      ainaCommands({ commitments: [myvi] }),
      {
        kind: "changeCommitments",
        from: "2027-04-25",
        rows: [{ what: "Myvi loan", amount: rm(600), day: 5 }],
        removed: [],
        ends: [],
      },
      "person",
    ),
    { ok: false, refusal: "It can't end before it starts." },
  );
});

test("bug 5: removing a never-started starter drops its payday and gives the old starts back", () => {
  const stopped = run(ainaCommands(), { kind: "stopSource", sourceId: "salary", last: "2026-10-25" });
  const added = run(stopped, {
    kind: "addSource",
    id: "job",
    name: "Job",
    amount: rm(4000),
    day: 10,
    from: "2026-12-01",
  });
  assert.equal(added.state.paydays.at(-1)?.sourceId, "job");
  assert.equal(naturalStart(added.state, 5), "2026-12-10");

  const removed = run(added, { kind: "removeSource", sourceId: "job" });
  assert.deepEqual(removed.state.paydays, stopped.state.paydays);
  for (let pm = 0; pm <= 12; pm += 1) assert.equal(naturalStart(removed.state, pm), naturalStart(stopped.state, pm));
  assert.equal(naturalStart(removed.state, 5), "2026-11-25");
  assert.equal(payMonth(removed, 4).to, "2026-11-24");
  assert.deepEqual(
    removed.sources.map((source) => source.id),
    ["salary"],
  );
});

test("bug 6: a Plan row moves with its pay month, so Fix finds it", () => {
  const facts = ainaCommands({
    plan: [
      { id: "plan-1", from: "2026-06-25", save: rm(254) },
      { id: "plan-2", from: "2027-01-25", save: rm(300) },
    ],
  });
  const before = pmOf(facts.state, "2027-01-25");
  const moved = run(facts, { kind: "newDay", sourceId: "salary", day: 20 });
  assert.equal(moved.plan[1].from, "2027-01-20");
  assert.equal(pmOf(moved.state, "2027-01-20"), before);

  // Fix to RM 400: still 20 Jan, the same pay month, whether or not the wheel's date comes with it. The prototype moved it.
  for (const from of [undefined, "2027-01-20"]) {
    const fixed = run(moved, { kind: "fixPlan", id: "plan-2", save: rm(400), ...(from ? { from } : {}) });
    assert.deepEqual(fixed.plan[1], { id: "plan-2", from: "2027-01-20", save: rm(400) });
    assert.equal(payMonth(fixed, before ?? -1).keepAmount, rm(400));
    assert.equal(payMonth(fixed, (before ?? -1) - 1).keepAmount, rm(254));
  }
});

test("bug 7: the old figure is the first step, and that date replaces it", () => {
  const tutoring: RepeatSource = {
    id: "tutoring",
    name: "Tutoring",
    day: 28,
    startsPayMonth: false,
    steps: [{ from: "2027-01-01", amount: rm(300) }],
    until: null,
    nextNatural: "2027-01-28",
  };
  const facts = ainaCommands({ sources: [SALARY, tutoring] });
  // The tally's old figure: RM 300, not RM 0.
  assert.equal(amountOn(tutoring, "2027-01-01"), rm(300));

  const after = run(facts, { kind: "newAmount", sourceId: "tutoring", from: "2027-01-01", amount: rm(400) });
  const changed = after.sources.find((source) => source.id === "tutoring");
  assert.deepEqual(changed?.steps, [{ from: "2027-01-01", amount: rm(400) }]);
  assert.equal(changed?.nextNatural, "2027-01-28");

  // First row 28 Jan at 400, nothing before January: the prototype paid RM 400 on 28 Nov and 28 Dec.
  const rows = expectedRows(after.sources, after.state, "2026-11-16", "2027-02-01").filter(
    (row) => row.sourceId === "tutoring",
  );
  assert.deepEqual(
    rows.map((row) => [row.date, row.amount]),
    [["2027-01-28", rm(400)]],
  );
  assert.equal(payMonth(after, 5).moneyIn, rm(3300));
  assert.equal(payMonth(after, 6).moneyIn, rm(3300));
  assert.equal(payMonth(after, 7).moneyIn, rm(3700));

  // A later start stays legitimate: the wheel still offers the paydays after it.
  const later = run(facts, { kind: "newAmount", sourceId: "tutoring", from: "2027-01-25", amount: rm(400) });
  const landed = tickTo(later, "2027-01-31");
  assert.equal(landed.moneyIn.find((row) => row.what === "Tutoring")?.amount, rm(400));
  assert.equal(amountOn(later.sources[1], "2027-01-01"), rm(300));
});

test("bug 2: in a first month the start can't pass a row that wouldn't move with it", () => {
  const first: CommandFacts = {
    ...firstMonth("2026-10-25", {
      today: "2026-11-01",
      moneyIn: [
        { id: "salary-0", what: "Salary", amount: rm(3300), date: "2026-10-25" },
        { id: "bonus", what: "Bonus", amount: rm(300), date: "2026-10-28" },
      ],
    }),
    postings: [{ recordId: "salary-0", sourceId: "salary", natural: "2026-10-25", kind: "repeat", of: null }],
    trashed: { commitments: [], plan: [] },
  };
  const move = (date: string): MoneyCommand => ({ kind: "moveStart", pm: 0, date });

  // The wheel stops there, and the engine refuses past it.
  assert.equal(moveBounds(first, 0).last, "2026-10-28");
  assert.equal(refusal(first, move("2026-10-30")), "Pick a date from 26 Sep to 28 Oct.");

  const after = run(first, move("2026-10-28"));
  assert.equal(after.moneyIn[0].date, "2026-10-28");
  assert.equal(after.moneyIn[1].date, "2026-10-28");
  assert.equal(payMonth(after, 0).moneyIn, rm(3600));

  // A spend stops it too.
  const spent: CommandFacts = { ...first, spending: [{ date: "2026-10-27", amount: rm(8) }] };
  assert.equal(moveBounds(spent, 0).last, "2026-10-27");
  // Not a spend from before its start, which has no pay month to fall out of.
  const earlier: CommandFacts = { ...first, spending: [{ date: "2026-10-20", amount: rm(8) }] };
  assert.equal(moveBounds(earlier, 0).last, "2026-10-28");
  // And a row with no amount is still a row.
  const empty: CommandFacts = { ...first, spending: [{ date: "2026-10-26", amount: null }] };
  assert.equal(moveBounds(empty, 0).last, "2026-10-26");

  // A side source's row due but not added yet counts as much as one that's in.
  const tutoring: RepeatSource = {
    id: "tutoring",
    name: "Tutoring",
    day: 26,
    startsPayMonth: false,
    steps: [{ from: "2026-10-01", amount: rm(100) }],
    until: null,
    nextNatural: "2026-10-26",
  };
  assert.equal(moveBounds({ ...first, sources: [...first.sources, tutoring] }, 0).last, "2026-10-26");
});

test("bug 2: the starter row, its top-ups and same-date linked one-offs don't count", () => {
  const first: CommandFacts = {
    ...firstMonth("2026-10-25", {
      today: "2026-11-01",
      moneyIn: [
        { id: "salary-0", what: "Salary", amount: rm(3300), date: "2026-10-25" },
        { id: "up", what: "Top-up", amount: rm(500), date: "2026-10-25" },
        { id: "leave", what: "Unpaid leave", amount: rm(-200), date: "2026-10-25" },
      ],
      sources: [{ ...SALARY, steps: [{ from: "2026-10-25", amount: rm(3800) }] }],
    }),
    postings: [
      { recordId: "salary-0", sourceId: "salary", natural: "2026-10-25", kind: "repeat", of: null },
      { recordId: "up", sourceId: "salary", natural: "2026-10-25", kind: "topup", of: "salary-0" },
      { recordId: "leave", sourceId: "salary", natural: "2026-10-25", kind: "beside", of: "salary-0" },
    ],
    trashed: { commitments: [], plan: [] },
  };
  assert.equal(moveBounds(first, 0).last, "2026-11-01");
  const after = run(first, { kind: "moveStart", pm: 0, date: "2026-10-30" });
  assert.deepEqual(
    after.moneyIn.map((row) => row.date),
    ["2026-10-30", "2026-10-30", "2026-10-30"],
  );
  assert.equal(payMonth(after, 0).moneyIn, rm(3600));

  // Typed on its date with no link, a row stays, so the start can't leave it.
  const typed: CommandFacts = {
    ...first,
    moneyIn: [...first.moneyIn, { id: "bonus", what: "Bonus", amount: rm(100), date: "2026-10-25" }],
  };
  assert.equal(moveBounds(typed, 0).last, "2026-10-25");
});

test("bug 2 is a first month's: a later month's start can pass a row, which falls in the month before", () => {
  const facts = ainaCommands({
    moneyIn: [...ainaCommands().moneyIn, { id: "bonus", what: "Bonus", amount: rm(300), date: "2026-10-26" }],
  });
  assert.equal(moveBounds(facts, 4).last, "2026-11-15");
  const after = run(facts, { kind: "moveStart", pm: 4, date: "2026-10-28" });
  assert.equal(payMonth(after, 3).moneyIn, rm(3600));
  assert.equal(payMonth(after, 4).moneyIn, rm(3300));
});
