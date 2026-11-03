// Moving one pay month's start (template-foundation.md, section 4). Figures marked golden come from running poc.html.
import assert from "node:assert/strict";
import { test } from "node:test";

import { naturalStart, pmOf, shownStart } from "../src/money/calendar";
import {
  applyCommand,
  moveBounds,
  type CommandFacts,
  type MoneyCommand,
  type MoneyInInsert,
  type Posting,
} from "../src/money/commands";
import { expectedRows, type RepeatSource } from "../src/money/schedule";
import { payMonth, today } from "../src/money/values";
import { ainaCommands, effects, firstMonth, NOTHING, refusal, rm, run, SALARY, tickTo } from "./money-fixtures";

const OCT = 4;
const NOV = 5;
const OCT_ROW = "salary-4";

const move = (pm: number, date: string): MoneyCommand => ({ kind: "moveStart", pm, date });

const posting = (over: Partial<Posting> & Pick<Posting, "recordId" | "kind">): Posting => ({
  sourceId: "salary",
  natural: "2026-10-25",
  of: OCT_ROW,
  ...over,
});

const rowDates = (facts: CommandFacts) =>
  Object.fromEntries(facts.moneyIn.map((row) => [row.id, row.date])) as Record<string, string>;

// ---- that month only ------------------------------------------------------------------------------------------------

test("25 Oct's start moved to 28 Oct: that month only, and its row goes with it", () => {
  const facts = ainaCommands();
  const done = effects(facts, move(OCT, "2026-10-28"));
  assert.deepEqual(done, {
    ...NOTHING,
    patches: [{ table: "moneyIn", id: OCT_ROW, date: "2026-10-28" }],
    state: { ...facts.state, moved: { "2026-10-25": "2026-10-28" } },
  });

  const after = run(facts, move(OCT, "2026-10-28"));
  // 25 Nov stays next.
  assert.equal(shownStart(after.state, NOV), "2026-11-25");
  assert.equal(naturalStart(after.state, OCT), "2026-10-25");
  assert.equal(after.sources[0].nextNatural, "2026-11-25");
  // The other rows stay, and the row keeps its amount.
  assert.deepEqual(after.moneyIn.find((row) => row.id === OCT_ROW)?.amount, rm(3300));
  assert.equal(rowDates(after)["salary-3"], "2026-09-25");
  // Golden: the months it touches.
  const nov = payMonth(after, OCT);
  const oct = payMonth(after, OCT - 1);
  assert.deepEqual(
    [oct.from, oct.to, oct.moneyIn, oct.commitments, oct.spent, oct.kept],
    ["2026-09-25", "2026-10-27", rm(3300), rm(2150), rm(1261), rm(-111)],
  );
  assert.deepEqual(
    [nov.from, nov.to, nov.moneyIn, nov.commitments, nov.spent, nov.kept],
    ["2026-10-28", "2026-11-24", rm(3300), rm(1730), rm(695), rm(875)],
  );
  assert.equal(nov.movedNote, "Moved from 25 Oct. Kept in Oct and Nov changed.");
  const next = payMonth(after, NOV);
  assert.deepEqual([next.from, next.commitments, next.movedNote], ["2026-11-25", rm(2030), null]);
});

test("lookups still use its natural date", () => {
  const facts = ainaCommands({
    plan: [
      { id: "plan-1", from: "2026-06-25", keep: 20 },
      { id: "plan-2", from: "2026-10-25", keep: 30 },
    ],
  });
  const raised = run(facts, { kind: "newAmount", sourceId: "salary", from: "2026-10-25", amount: rm(3800) });
  const after = run(raised, move(OCT, "2026-10-28"));
  assert.equal(payMonth(after, OCT).keepPct, 30);
  assert.equal(payMonth(after, OCT).moneyIn, rm(3800));

  // And a date before the natural one: the row is still that month's.
  const earlier = run(raised, move(OCT, "2026-10-20"));
  assert.equal(pmOf(earlier.state, "2026-10-20"), OCT);
  assert.equal(payMonth(earlier, OCT).keepPct, 30);
  assert.equal(payMonth(earlier, OCT).moneyIn, rm(3800));
  assert.equal(payMonth(earlier, OCT - 1).keepPct, 20);
});

test("its top-ups and a one-off on its date go too; other rows stay", () => {
  const facts = ainaCommands();
  const moneyIn = [
    ...facts.moneyIn,
    { id: "up", what: "Top-up", amount: rm(500), date: "2026-10-25" },
    { id: "leave", what: "Unpaid leave", amount: rm(-200), date: "2026-10-25" },
    { id: "elsewhere", what: "Docked", amount: rm(-50), date: "2026-10-26" },
    { id: "typed", what: "Bonus", amount: rm(100), date: "2026-10-25" },
    { id: "older-up", what: "Top-up", amount: rm(500), date: "2026-09-25" },
  ];
  const postings = [
    ...facts.postings,
    posting({ recordId: "up", kind: "topup" }),
    posting({ recordId: "leave", kind: "beside" }),
    posting({ recordId: "elsewhere", kind: "beside" }),
    posting({ recordId: "older-up", kind: "topup", natural: "2026-09-25", of: "salary-3" }),
  ];
  const steps = [
    { from: "2026-06-25", amount: rm(3300) },
    { from: "2026-09-25", amount: rm(3800) },
  ];
  const withRows: CommandFacts = { ...facts, moneyIn, postings, sources: [{ ...SALARY, steps }] };
  const after = run(withRows, move(OCT, "2026-10-28"));
  const dates = rowDates(after);
  for (const id of [OCT_ROW, "up", "leave"]) assert.equal(dates[id], "2026-10-28", id);
  assert.equal(dates.elsewhere, "2026-10-26");
  assert.equal(dates.typed, "2026-10-25");
  assert.equal(dates["older-up"], "2026-09-25");
});

test("a side source's row on that date stays, as only the starter's row moves", () => {
  const tutoring: RepeatSource = {
    id: "tutoring",
    name: "Tutoring",
    day: 25,
    startsPayMonth: false,
    steps: [{ from: "2026-10-01", amount: rm(300) }],
    until: null,
    nextNatural: "2026-11-25",
  };
  const facts = ainaCommands();
  const withSide: CommandFacts = {
    ...facts,
    sources: [SALARY, tutoring],
    moneyIn: [...facts.moneyIn, { id: "tut", what: "Tutoring", amount: rm(300), date: "2026-10-25" }],
    postings: [
      ...facts.postings,
      { recordId: "tut", sourceId: "tutoring", natural: "2026-10-25", kind: "repeat", of: null },
    ],
  };
  const after = run(withSide, move(OCT, "2026-10-28"));
  assert.equal(rowDates(after).tut, "2026-10-25");
  assert.equal(rowDates(after)[OCT_ROW], "2026-10-28");
});

test("a stopped Salary's rows still move, with their top-up", () => {
  const stopped = run(ainaCommands(), { kind: "stopSource", sourceId: "salary", last: "2026-09-25" });
  const upId = stopped.postings.find((p) => p.kind === "topup")?.recordId ?? "";
  const after = run(stopped, move(OCT, "2026-10-28"));
  assert.equal(rowDates(after)[OCT_ROW], "2026-10-28");
  assert.equal(rowDates(after)[upId], "2026-10-28");
  assert.equal(payMonth(after, OCT).moneyIn, 0);
});

test("a late raise after a move: the top-up goes on the row's shown date", () => {
  const moved = run(ainaCommands(), move(OCT, "2026-10-28"));
  // The wheel reads where the month shows, and the step still goes on its natural date.
  const done = effects(moved, { kind: "newAmount", sourceId: "salary", from: "2026-10-28", amount: rm(3800) });
  const rows = done.inserts.filter((row): row is MoneyInInsert => row.table === "moneyIn");
  assert.deepEqual(
    rows.map((row) => [row.what, row.amount, row.date, row.posting.natural]),
    [["Top-up", rm(500), "2026-10-28", "2026-10-25"]],
  );
});

test("moved back to its natural date, it's no longer moved", () => {
  const facts = ainaCommands();
  const moved = run(facts, move(OCT, "2026-10-28"));
  const back = run(moved, move(OCT, "2026-10-25"));
  assert.deepEqual(back.state.moved, {});
  assert.equal(rowDates(back)[OCT_ROW], "2026-10-25");
  assert.equal(payMonth(back, OCT).movedNote, null);
});

test("asked again, there's nothing to write, whatever the date is by now", () => {
  const facts = ainaCommands();
  assert.deepEqual(effects(facts, move(OCT, "2026-10-25")), NOTHING);
  const moved = run(facts, move(OCT, "2026-10-28"));
  assert.deepEqual(effects(moved, move(OCT, "2026-10-28")), NOTHING);
  const later = tickTo(moved, "2027-09-01");
  assert.deepEqual(effects(later, move(OCT, "2026-10-28")), NOTHING);
});

// ---- a month still to come ------------------------------------------------------------------------------------------

test("a month still to come: only where its row will land moves", () => {
  const facts = ainaCommands();
  const done = effects(facts, move(NOV, "2026-11-28"));
  assert.deepEqual(done.patches, []);
  assert.deepEqual(done.inserts, []);
  assert.deepEqual(done.sources, [{ op: "set", source: SALARY, nextDue: "2026-11-28" }]);
  assert.deepEqual(done.state?.moved, { "2026-11-25": "2026-11-28" });

  const after = run(facts, move(NOV, "2026-11-28"));
  // Golden.
  const nov = payMonth(after, OCT);
  const dec = payMonth(after, NOV);
  assert.deepEqual(
    [nov.to, nov.moneyIn, nov.commitments, nov.spent, nov.kept],
    ["2026-11-27", rm(3300), rm(2330), rm(806), rm(164)],
  );
  assert.deepEqual([dec.from, dec.to, dec.moneyIn, dec.commitments], ["2026-11-28", "2026-12-24", rm(3300), rm(1730)]);
  assert.equal(dec.movedNote, "Moved from 25 Nov. Kept in Nov changed.");

  assert.deepEqual(
    expectedRows(after.sources, after.state, "2026-11-16", "2026-12-01").map((row) => [row.natural, row.date]),
    [["2026-11-25", "2026-11-28"]],
  );
  // It lands where it shows, and it's still looked up by its natural date.
  const landed = tickTo(after, "2026-11-28");
  const row = landed.moneyIn.at(-1);
  assert.equal(row?.date, "2026-11-28");
  assert.equal(landed.postings.at(-1)?.natural, "2026-11-25");
  assert.equal(landed.sources[0].nextNatural, "2026-12-25");
  assert.equal(payMonth(landed, NOV).moneyIn, rm(3300));
});

test("a month moved earlier lands early, and the next one doesn't come again", () => {
  const facts = { ...ainaCommands(), today: "2026-11-20" };
  const after = run(facts, move(NOV, "2026-11-22"));
  const landed = tickTo(after, "2026-11-22");
  assert.equal(landed.moneyIn.at(-1)?.date, "2026-11-22");
  assert.equal(landed.postings.at(-1)?.natural, "2026-11-25");
  assert.equal(landed.sources[0].nextNatural, "2026-12-25");
  assert.equal(pmOf(landed.state, "2026-11-22"), NOV);
  assert.deepEqual(expectedRows(landed.sources, landed.state, "2026-11-23", "2026-12-20"), []);
});

// ---- the wheel's bounds ---------------------------------------------------------------------------------------------

test("the wheel keeps the prototype's bounds: between its neighbours, and today between now and next", () => {
  const facts = ainaCommands();
  // Golden, for offsets -4 to 2 and 6 in the prototype, which is pay months 0 to 6 and 10. The first month's last date is
  // bug 2's: she spent on its first day, and the prototype's 24 Jul would leave that in no pay month.
  const golden: [number, string, string][] = [
    [0, "2026-05-26", "2026-06-25"],
    [1, "2026-06-26", "2026-08-24"],
    [2, "2026-07-26", "2026-09-24"],
    [3, "2026-08-26", "2026-10-24"],
    [4, "2026-09-26", "2026-11-15"],
    [5, "2026-11-16", "2026-12-24"],
    [6, "2026-11-26", "2027-01-24"],
    [10, "2027-03-26", "2027-05-24"],
  ];
  for (const [pm, first, last] of golden) {
    const bounds = moveBounds(facts, pm);
    assert.deepEqual([bounds.first, bounds.last], [first, last], `pay month ${pm}`);
  }
  // Golden: once a month has moved, its neighbours stop where it shows.
  const moved = run(facts, move(OCT, "2026-10-28"));
  assert.equal(moveBounds(moved, OCT - 1).last, "2026-10-27");
  assert.equal(moveBounds(moved, NOV).first, "2026-11-16");
  assert.equal(moveBounds(run(facts, move(NOV, "2026-11-28")), NOV + 1).first, "2026-11-29");
});

test("what the wheel says will change, naming only the months that have started", () => {
  const facts = ainaCommands();
  // Golden: keptNames.
  assert.equal(moveBounds(facts, 0).changes, "Kept in Jul changes too.");
  assert.equal(moveBounds(facts, 3).changes, "Kept in Sep and Oct changes too.");
  assert.equal(moveBounds(facts, OCT).changes, "Kept in Oct and Nov changes too.");
  assert.equal(moveBounds(facts, NOV).changes, "Kept in Nov changes too.");
  assert.equal(moveBounds(facts, NOV + 1).changes, "");
});

test("past its bounds is refused in words, and nothing is written", () => {
  const facts = ainaCommands();
  assert.equal(refusal(facts, move(OCT, "2026-11-16")), "Pick a date from 26 Sep to 15 Nov.");
  assert.equal(refusal(facts, move(OCT, "2026-09-25")), "Pick a date from 26 Sep to 15 Nov.");
  assert.equal(refusal(facts, move(NOV, "2026-11-15")), "Pick a date from 16 Nov to 24 Dec.");
  assert.equal(refusal(facts, move(NOV, "2026-12-25")), "Pick a date from 16 Nov to 24 Dec.");
  // The edges themselves are allowed.
  assert.equal(shownStart(run(facts, move(OCT, "2026-09-26")).state, OCT), "2026-09-26");
  assert.equal(shownStart(run(facts, move(OCT, "2026-11-15")).state, OCT), "2026-11-15");
  assert.equal(shownStart(run(facts, move(NOV, "2026-11-16")).state, NOV), "2026-11-16");
  assert.equal(shownStart(run(facts, move(NOV, "2026-12-24")).state, NOV), "2026-12-24");
});

test("only a pay month a person can reach, and only a real date", () => {
  const facts = ainaCommands();
  assert.equal(refusal(facts, move(-1, "2026-06-20")), "That pay month isn't here.");
  assert.equal(refusal(facts, move(1.5, "2026-06-20")), "That pay month isn't here.");
  assert.equal(refusal(facts, move(9999, "2026-06-20")), "That pay month isn't here.");
  assert.equal(refusal(facts, move(OCT + 7, "2027-06-01")), "You can move a pay month up to 6 ahead.");
  assert.equal(refusal(facts, move(OCT, "2026-13-40")), "Pick a date.");
  assert.equal(refusal(facts, move(OCT, "soon")), "Pick a date.");
  // Six ahead is the calendar's last page, and every page back to the first has the pill.
  assert.equal(applyCommand(facts, move(OCT + 6, "2027-04-28"), "person").ok, true);
  assert.equal(applyCommand(facts, move(0, "2026-06-20"), "person").ok, true);
});

// ---- a first month --------------------------------------------------------------------------------------------------

const first = (setupOn: string, today: string): CommandFacts => ({
  ...firstMonth(setupOn, { today }),
  postings: [{ recordId: "salary-0", sourceId: "salary", natural: "2026-10-25", kind: "repeat", of: null }],
  trashed: { commitments: [], plan: [] },
});

test("a first month's table, through the command", () => {
  const moved = run(first("2026-11-15", "2026-11-18"), move(0, "2026-11-17"));
  assert.equal(moved.moneyIn[0].date, "2026-11-17");
  const later = today(moved);
  assert.equal(later.pool, rm(1016));
  assert.equal(later.limit, rm(145));

  const early = run(first("2026-11-01", "2026-11-06"), move(0, "2026-11-05"));
  assert.equal(today(early).pool, rm(1016));
  assert.equal(today(early).limit, rm(53));
});

test("a first month keeps the prototype's lower bound, a month back from her last payday", () => {
  const facts = first("2026-11-15", "2026-11-15");
  assert.equal(moveBounds(facts, 0).first, "2026-09-26");
  const earlier = run(facts, move(0, "2026-09-26"));
  assert.equal(shownStart(earlier.state, 0), "2026-09-26");
  assert.equal(earlier.moneyIn[0].date, "2026-09-26");
  assert.equal(moveBounds(facts, 0).changes, "Kept in Nov changes too.");
});

// ---- Claude ---------------------------------------------------------------------------------------------------------

test("Claude moving a start posts a notice; a person's move and a no-op post none", () => {
  const facts = ainaCommands();
  assert.deepEqual(effects(facts, move(OCT, "2026-10-28"), "claude").notices, [
    { kind: "claude_changed", what: "Salary", actor: "claude" },
  ]);
  assert.deepEqual(effects(facts, move(OCT, "2026-10-28"), "person").notices, []);
  assert.deepEqual(effects(facts, move(OCT, "2026-10-25"), "claude").notices, []);
});

// ---- what a move has to live with -----------------------------------------------------------------------------------

test("a new starter over a moved month lands where that month shows", () => {
  const moved = run(ainaCommands(), move(OCT, "2026-10-28"));
  const stopped = run(moved, { kind: "stopSource", sourceId: "salary", last: "2026-10-25" });
  const after = run(stopped, {
    kind: "addSource",
    id: "job",
    name: "Job",
    amount: rm(4000),
    day: 25,
    from: "2026-10-01",
  });
  const row = after.moneyIn.find((candidate) => candidate.what === "Job");
  assert.equal(row?.date, "2026-10-28");
  assert.equal(after.postings.find((p) => p.recordId === row?.id)?.natural, "2026-10-25");
});

test("removing a new starter forgets a move made on its dates", () => {
  const stopped = run(ainaCommands(), { kind: "stopSource", sourceId: "salary", last: "2026-10-25" });
  const added = run(stopped, {
    kind: "addSource",
    id: "job",
    name: "Job",
    amount: rm(4000),
    day: 10,
    from: "2026-12-01",
  });
  assert.equal(naturalStart(added.state, 5), "2026-12-10");
  const moved = run(added, move(5, "2026-12-12"));
  const removed = run(moved, { kind: "removeSource", sourceId: "job" });
  assert.deepEqual(removed.state.moved, {});
  assert.equal(shownStart(removed.state, 5), "2026-11-25");
});

test("a new day drops moves ahead, and the rows behind stay where they were moved", () => {
  const moved = run(run(ainaCommands(), move(OCT, "2026-10-28")), move(NOV, "2026-11-28"));
  const after = run(moved, { kind: "newDay", sourceId: "salary", day: 20 });
  assert.deepEqual(after.state.moved, { "2026-10-25": "2026-10-28" });
  assert.equal(rowDates(after)[OCT_ROW], "2026-10-28");
  assert.equal(shownStart(after.state, NOV), "2026-11-20");
});
