// What the When wheel shows as it turns: previewChange runs the same engine as the save, and writes nothing. Figures
// marked golden come from running poc.html's previewEdit at the same wheel position. Wheel offsets there are pay months
// here: 0 is pay month 4, the one under way.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  applyCommand,
  previewChange,
  type ChangeDraft,
  type CommandFacts,
  type MoneyCommand,
} from "../src/money/commands";
import type { RepeatSource } from "../src/money/schedule";
import type { CommitmentRow, PlanRow } from "../src/money/values";
import { ainaCommands, NOTHING, rm, run, SALARY } from "./money-fixtures";

const NOW = 4;
const pmAt = (offset: number) => NOW + offset;

const amount = (salary: number): ChangeDraft => ({ kind: "newAmount", sourceId: "salary", amount: rm(salary) });

const commits = (over: Partial<Extract<ChangeDraft, { kind: "changeCommitments" }>>): ChangeDraft => ({
  kind: "changeCommitments",
  rows: [],
  removed: [],
  ends: [],
  ...over,
});

const save = (ringgit: number): ChangeDraft => ({ kind: "changeSave", save: rm(ringgit) });

/** What the prototype's screen reads, with the words the preview gives. */
function reads(facts: CommandFacts, draft: ChangeDraft, pm: number) {
  const p = previewChange(facts, draft, pm);
  return {
    tally: p.tally.map(({ label, value }) => [label, value]),
    now: `RM ${p.perDay / 100}`,
    was: p.perDayWas === null ? null : `RM ${p.perDayWas / 100}`,
    label: p.perDayLabel,
    tip: p.tip,
    until: p.until,
    past: p.past,
    saveOff: p.same,
  };
}

// ---- a new amount ---------------------------------------------------------------------------------------------------

test("a raise from the next payday", () => {
  assert.deepEqual(reads(ainaCommands(), amount(3800), pmAt(1)), {
    tally: [["Salary", "RM 3,300 → RM 3,800"]],
    now: "RM 47",
    was: "RM 34",
    label: "a day from 25 Nov",
    tip: "25 Nov – 24 Dec, 30 days\nMoney in RM 3,800, savings RM 354",
    until: "",
    past: "",
    saveOff: false,
  });
});

test("a raise from a payday passed: which months' Kept changes, and today's figure", () => {
  assert.deepEqual(reads(ainaCommands(), amount(3800), pmAt(-1)), {
    tally: [["Salary", "RM 3,300 → RM 3,800"]],
    now: "RM 46",
    was: "RM 33",
    label: "a day now",
    tip: "25 Oct – 24 Nov, 31 days\nMoney in RM 3,800, savings RM 354",
    until: "",
    past: "Kept in Oct changes too.",
    saveOff: false,
  });
  assert.equal(reads(ainaCommands(), amount(3800), pmAt(-3)).past, "Kept in Aug, Sep and Oct changes too.");
  assert.equal(previewChange(ainaCommands(), amount(3800), pmAt(0)).past, "");
});

test("the old figure shows only when it reads differently in whole ringgit", () => {
  assert.deepEqual(reads(ainaCommands(), amount(3301), pmAt(1)), {
    tally: [["Salary", "RM 3,300 → RM 3,301"]],
    now: "RM 34",
    was: null,
    label: "a day from 25 Nov",
    tip: "25 Nov – 24 Dec, 30 days\nMoney in RM 3,301, savings RM 254",
    until: "",
    past: "",
    saveOff: false,
  });
});

const RAISED = () =>
  run(ainaCommands(), { kind: "newAmount", sourceId: "salary", from: "2026-09-25", amount: rm(3800) });

test("a change slotted before a later one runs until it, and rows after keep the later amount", () => {
  const facts = RAISED();
  assert.deepEqual(reads(facts, amount(3500), pmAt(-3)), {
    tally: [["Salary", "RM 3,300 → RM 3,500"]],
    now: "RM 46",
    was: null,
    label: "a day now",
    tip: "25 Oct – 24 Nov, 31 days\nMoney in RM 3,800, savings RM 354",
    until: "Until 25 Sep, when RM 3,800 starts.",
    past: "Kept in Aug and Sep changes too.",
    saveOff: false,
  });
  const from = previewChange(facts, amount(3500), pmAt(-3)).from;
  const after = run(facts, { kind: "newAmount", sourceId: "salary", from, amount: rm(3500) });
  const net = (id: string) =>
    (after.moneyIn.find((row) => row.id === id)?.amount ?? 0) +
    after.postings
      .filter((p) => p.kind === "topup" && p.of === id)
      .reduce((sum, p) => sum + (after.moneyIn.find((row) => row.id === p.recordId)?.amount ?? 0), 0);
  assert.deepEqual(["salary-1", "salary-2", "salary-3", "salary-4"].map(net), [rm(3500), rm(3500), rm(3800), rm(3800)]);
});

test("already that amount on this date: Save stays off, and saving it would write nothing", () => {
  const facts = RAISED();
  assert.deepEqual(reads(facts, amount(3800), pmAt(0)), {
    tally: [["Salary", "RM 3,800 → RM 3,800"]],
    now: "RM 46",
    was: null,
    label: "a day now",
    tip: "25 Oct – 24 Nov, 31 days\nMoney in RM 3,800, savings RM 354",
    until: "",
    past: "Already RM 3,800 on this date",
    saveOff: true,
  });
  const result = applyCommand(
    facts,
    { kind: "newAmount", sourceId: "salary", from: "2026-10-25", amount: rm(3800) },
    "person",
  );
  assert.deepEqual(result, { ok: true, effects: NOTHING });
});

test("a moved month reads from where it shows, and the old figure is for that month's own length", () => {
  const facts = run(ainaCommands(), { kind: "moveStart", pm: 5, date: "2026-11-28" });
  assert.deepEqual(reads(facts, amount(3800), pmAt(1)), {
    tally: [["Salary", "RM 3,300 → RM 3,800"]],
    now: "RM 61",
    was: "RM 47",
    label: "a day from 28 Nov",
    tip: "28 Nov – 24 Dec, 27 days\nMoney in RM 3,800, savings RM 414",
    until: "",
    past: "",
    saveOff: false,
  });
  assert.equal(previewChange(facts, amount(3800), pmAt(1)).from, "2026-11-28");
});

test("bug 7: a source that hasn't started shows its first step as the old figure, from its own first date", () => {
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
  // 1 Jan falls in the pay month from 25 Dec.
  const preview = previewChange(facts, { kind: "newAmount", sourceId: "tutoring", amount: rm(400) }, pmAt(2));
  assert.deepEqual(preview.tally, [{ label: "Tutoring", value: "RM 300 → RM 400" }]);
  assert.equal(preview.from, "2027-01-01");
  assert.equal(preview.perDayLabel, "a day from 1 Jan");
  assert.equal(preview.same, false);
  // And that's what the save does with it.
  const after = run(facts, { kind: "newAmount", sourceId: "tutoring", from: preview.from, amount: rm(400) });
  assert.deepEqual(after.sources[1].steps, [{ from: "2027-01-01", amount: rm(400) }]);
  // Asked for the same figure, it's already that.
  const same = previewChange(facts, { kind: "newAmount", sourceId: "tutoring", amount: rm(300) }, pmAt(2));
  assert.deepEqual([same.same, same.past], [true, "Already RM 300 on this date"]);
  // The next payday after it is a date of its own, with the first step as the old figure too.
  const later = previewChange(facts, { kind: "newAmount", sourceId: "tutoring", amount: rm(400) }, pmAt(3));
  assert.deepEqual([later.from, later.tally[0].value], ["2027-01-25", "RM 300 → RM 400"]);
});

test("a source that can't take it says why, with Save off", () => {
  const stopped = run(ainaCommands(), { kind: "stopSource", sourceId: "salary", last: "2026-10-25" });
  const preview = previewChange(stopped, amount(3800), pmAt(1));
  assert.deepEqual([preview.same, preview.past], [true, "Salary has stopped."]);
  const gone = previewChange(ainaCommands(), { kind: "newAmount", sourceId: "gone", amount: rm(400) }, pmAt(1));
  assert.deepEqual([gone.same, gone.past, gone.tally], [true, "That money isn't here any more.", []]);
});

test("a wheel position past the wheel's reach says so, with Save off", () => {
  const preview = previewChange(ainaCommands(), amount(3800), pmAt(7));
  assert.deepEqual([preview.same, preview.past], [true, "Pick a payday. The next one is 25 Nov."]);
});

// ---- commitments ----------------------------------------------------------------------------------------------------

const RENT_775 = { what: "Rent", amount: rm(775), day: 1 };
const RENT_800 = { what: "Rent", amount: rm(800), day: 1 };

test("a new amount on a commitment", () => {
  assert.deepEqual(reads(ainaCommands(), commits({ rows: [RENT_800] }), pmAt(1)), {
    tally: [["Rent", "RM 750 → RM 800"]],
    now: "RM 33",
    was: "RM 34",
    label: "a day from 25 Nov",
    tip: "25 Nov – 24 Dec, 30 days\nCommitments RM 2,080, savings RM 244",
    until: "",
    past: "",
    saveOff: false,
  });
  assert.deepEqual(reads(ainaCommands(), commits({ rows: [RENT_800] }), pmAt(-1)), {
    tally: [["Rent", "RM 750 → RM 800"]],
    now: "RM 31",
    was: "RM 33",
    label: "a day now",
    tip: "25 Oct – 24 Nov, 31 days\nCommitments RM 2,080, savings RM 244",
    until: "",
    past: "Kept in Oct changes too.",
    saveOff: false,
  });
});

test("a new day, a new row and a removed row each say so", () => {
  assert.deepEqual(reads(ainaCommands(), commits({ rows: [{ ...RENT_800, amount: rm(750), day: 2 }] }), pmAt(1)), {
    tally: [["Rent", "1st → 2nd"]],
    now: "RM 34",
    was: null,
    label: "a day from 25 Nov",
    tip: "25 Nov – 24 Dec, 30 days\nCommitments RM 2,030, savings RM 254",
    until: "",
    past: "",
    saveOff: false,
  });
  const lastDay = previewChange(
    ainaCommands(),
    commits({ rows: [{ what: "Rent", amount: rm(750), day: "last" }] }),
    pmAt(1),
  );
  assert.deepEqual(lastDay.tally, [{ label: "Rent", value: "1st → Last day" }]);
  assert.deepEqual(reads(ainaCommands(), commits({ rows: [{ what: "Insurance", amount: rm(90), day: 3 }] }), pmAt(1)), {
    tally: [["Insurance", "New, RM 90"]],
    now: "RM 31",
    was: "RM 34",
    label: "a day from 25 Nov",
    tip: "25 Nov – 24 Dec, 30 days\nCommitments RM 2,120, savings RM 236",
    until: "",
    past: "",
    saveOff: false,
  });
  assert.deepEqual(reads(ainaCommands(), commits({ removed: ["phone"] }), pmAt(1)), {
    tally: [["Phone", "Removed"]],
    now: "RM 35",
    was: "RM 34",
    label: "a day from 25 Nov",
    tip: "25 Nov – 24 Dec, 30 days\nCommitments RM 1,980, savings RM 264",
    until: "",
    past: "",
    saveOff: false,
  });
});

const row = (id: string, what: string, money: number, day: number, from: string): CommitmentRow => ({
  id,
  what,
  amount: rm(money),
  day,
  from,
  until: null,
});

const withLater = () => {
  const facts = ainaCommands();
  return {
    ...facts,
    commitments: [...facts.commitments, row("rent-800", "Rent", 800, 1, "2027-01-01")],
  };
};

const withTwoLater = () => {
  const facts = withLater();
  return { ...facts, commitments: [...facts.commitments, row("phone-60", "Phone", 60, 20, "2027-01-01")] };
};

test("a change before a later row of its name runs until that row", () => {
  assert.deepEqual(reads(withLater(), commits({ rows: [RENT_775] }), pmAt(1)), {
    tally: [["Rent", "RM 750 → RM 775"]],
    now: "RM 33",
    was: "RM 34",
    label: "a day from 25 Nov",
    tip: "25 Nov – 24 Dec, 30 days\nCommitments RM 2,055, savings RM 249",
    until: "Until 1 Jan, when RM 800 starts.",
    past: "",
    saveOff: false,
  });
  const two = previewChange(
    withTwoLater(),
    commits({ rows: [RENT_775, { what: "Phone", amount: rm(55), day: 20 }] }),
    pmAt(1),
  );
  assert.deepEqual(two.tally, [
    { label: "Rent", value: "RM 750 → RM 775" },
    { label: "Phone", value: "RM 50 → RM 55" },
  ]);
  assert.equal(two.until, "Rent: until 1 Jan, when RM 800 starts. Phone: until 1 Jan, when RM 60 starts.");
});

test("already like this on this date: Save stays off", () => {
  const one = reads(withLater(), commits({ rows: [RENT_800] }), pmAt(3));
  assert.deepEqual(one, {
    tally: [["Rent", "RM 800 → RM 800"]],
    now: "RM 36",
    was: null,
    label: "a day from 25 Jan",
    tip: "25 Jan – 24 Feb, 31 days\nCommitments RM 1,900, savings RM 280",
    until: "",
    past: "Already RM 800 on this date",
    saveOff: true,
  });
  const two = previewChange(
    withTwoLater(),
    commits({ rows: [RENT_800, { what: "Phone", amount: rm(60), day: 20 }] }),
    pmAt(3),
  );
  assert.deepEqual([two.same, two.past], [true, "Already like this on this date"]);

  const facts = ainaCommands();
  const ended: CommandFacts = {
    ...facts,
    commitments: facts.commitments.map((c) => (c.id === "phone" ? { ...c, until: "2026-12-31" } : c)),
  };
  assert.deepEqual(reads(ended, commits({ removed: ["Phone"] }), pmAt(4)), {
    tally: [["Phone", "Removed"]],
    now: "RM 43",
    was: null,
    label: "a day from 25 Feb",
    tip: "25 Feb – 24 Mar, 28 days\nCommitments RM 1,800, savings RM 300",
    until: "",
    past: "Already like this on this date",
    saveOff: true,
  });
});

test("removing a name on a date it hasn't started by: already like this, though a save would take its row", () => {
  // Golden: SPayLater starts on 1 Nov, and the wheel is on 25 Oct.
  const facts = ainaCommands();
  const preview = previewChange(facts, commits({ removed: ["SPayLater"] }), pmAt(0));
  assert.deepEqual([preview.same, preview.past], [true, "Already like this on this date"]);
  assert.deepEqual(preview.tally, [{ label: "SPayLater", value: "Removed" }]);
  assert.deepEqual([preview.perDay, preview.perDayWas], [rm(33), null]);

  // Save is off for her. Claude has no wheel, and bug 3 holds: what starts from that date goes.
  const after = run(facts, { ...commits({ removed: ["SPayLater"] }), from: preview.from } as MoneyCommand);
  assert.equal(
    after.commitments.some((c) => c.what === "SPayLater"),
    false,
  );
});

test("bug 4: past a name's end the save would be refused, so the wheel says that", () => {
  const preview = previewChange(
    ainaCommands(),
    commits({ rows: [{ what: "Myvi loan", amount: rm(600), day: 5 }] }),
    // 25 Apr, past its end of 31 Mar 2027: the wheel stops short of it.
    pmAt(6),
  );
  assert.deepEqual([preview.same, preview.past], [true, "It can't end before it starts."]);
});

// ---- the Plan -------------------------------------------------------------------------------------------------------

test("your savings, from the next payday (revision 10: an amount)", () => {
  assert.deepEqual(reads(ainaCommands(), save(300), pmAt(1)), {
    tally: [["Savings", "RM 254 → RM 300"]],
    now: "RM 32",
    was: "RM 34",
    label: "a day from 25 Nov",
    tip: "25 Nov – 24 Dec, 30 days\nCommitments RM 2,030, savings RM 300",
    until: "",
    past: "",
    saveOff: false,
  });
});

const PLAN_500: PlanRow = { id: "plan-500", from: "2027-02-25", save: rm(500) };
/** Aina's first row, from before revision 10: its share, which counts until it has an amount. */
const PLAN_1: PlanRow = { id: "plan-1", from: "2026-06-25", keep: 20 };

test("before a later Plan row, it runs until that row", () => {
  const facts = ainaCommands({ plan: [PLAN_1, PLAN_500] });
  assert.deepEqual(reads(facts, save(300), pmAt(1)), {
    tally: [["Savings", "RM 254 → RM 300"]],
    now: "RM 32",
    was: "RM 34",
    label: "a day from 25 Nov",
    tip: "25 Nov – 24 Dec, 30 days\nCommitments RM 2,030, savings RM 300",
    until: "Until 25 Feb, when RM 500 starts.",
    past: "",
    saveOff: false,
  });
});

test("already that amount on this date", () => {
  const facts = ainaCommands({ plan: [PLAN_1, { id: "plan-400", from: "2026-12-25", save: rm(400) }] });
  assert.deepEqual(reads(facts, save(400), pmAt(2)), {
    tally: [["Savings", "RM 400 → RM 400"]],
    now: "RM 28",
    was: null,
    label: "a day from 25 Dec",
    tip: "25 Dec – 24 Jan, 31 days\nCommitments RM 2,030, savings RM 400",
    until: "",
    past: "Already RM 400 on this date",
    saveOff: true,
  });
});

test("Plan's wheel starts at next payday: a date already under way says so", () => {
  const preview = previewChange(ainaCommands(), save(300), pmAt(0));
  assert.deepEqual(
    [preview.same, preview.past],
    [true, "Your savings can only change from your next payday, 25 Nov."],
  );
});

test("fixing a Plan row: where it stands, and onto a date that has a row", () => {
  const facts = ainaCommands({
    plan: [PLAN_1, { id: "plan-300", from: "2026-12-25", save: rm(300) }, PLAN_500],
  });
  const fix: ChangeDraft = { kind: "fixPlan", id: "plan-300", save: rm(350) };
  assert.deepEqual(reads(facts, fix, pmAt(2)), {
    tally: [["Savings", "RM 300 → RM 350"]],
    now: "RM 30",
    was: "RM 31",
    label: "a day from 25 Dec",
    tip: "25 Dec – 24 Jan, 31 days\nCommitments RM 2,030, savings RM 350",
    until: "Until 25 Feb, when RM 500 starts.",
    past: "",
    saveOff: false,
  });
  assert.deepEqual(reads(facts, fix, pmAt(4)), {
    tally: [["Savings", "RM 500 → RM 350"]],
    now: "RM 39",
    was: "RM 34",
    label: "a day from 25 Feb",
    tip: "25 Feb – 24 Mar, 28 days\nCommitments RM 1,850, savings RM 350",
    until: "",
    past: "That date already has a row.",
    saveOff: true,
  });
  // The same amount, moved to another date: nothing to tally.
  const moving = previewChange(facts, { kind: "fixPlan", id: "plan-300", save: rm(300) }, pmAt(3));
  assert.deepEqual([moving.tally, moving.from, moving.same], [[], "2027-01-25", false]);
});

// ---- it writes nothing ----------------------------------------------------------------------------------------------

test("a preview reads what the save writes, and changes nothing", () => {
  const facts = ainaCommands();
  const before = JSON.stringify(facts);
  const drafts: ChangeDraft[] = [amount(3800), commits({ rows: [RENT_800] }), save(300)];
  for (const draft of drafts) {
    const preview = previewChange(facts, draft, pmAt(1));
    assert.equal(preview.from, "2026-11-25");
    const command = { ...draft, from: preview.from } as MoneyCommand;
    assert.equal(applyCommand(facts, command, "person").ok, true);
  }
  assert.equal(JSON.stringify(facts), before);
});

test("a commitment's tally says its sen, and whole ringgit stay as they were", () => {
  const change = (amount: number) =>
    previewChange(ainaCommands(), commits({ rows: [{ what: "Rent", amount, day: 1 }] }), pmAt(1)).tally;
  assert.deepEqual(change(rm(750.5)), [{ label: "Rent", value: "RM 750 → RM 750.50" }]);
  assert.deepEqual(change(rm(800)), [{ label: "Rent", value: "RM 750 → RM 800" }]);
  const insurance = previewChange(
    ainaCommands(),
    commits({ rows: [{ what: "Insurance", amount: rm(90.05), day: 3 }] }),
    pmAt(1),
  ).tally;
  assert.deepEqual(insurance, [{ label: "Insurance", value: "New, RM 90.05" }]);
});
