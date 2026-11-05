// Commitments: what a person changes from a pay month, and an end date, which applies at once. Figures are Aina's.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  applyCommand,
  applyEffects,
  type CommandFacts,
  type CommitmentChange,
  type CommitmentEnd,
  type MoneyCommand,
} from "../src/money/commands";
import type { RepeatSource } from "../src/money/schedule";
import { inEffectOn, payMonth, type CommitmentRow } from "../src/money/values";
import { ainaCommands, effects, firstMonth, NOTHING, refusal, rm, run, tickTo } from "./money-fixtures";

const RENT_800: CommitmentRow = {
  id: "rent-800",
  what: "Rent",
  amount: rm(800),
  day: 1,
  from: "2027-01-01",
  until: null,
};

const withRows = (...rows: CommitmentRow[]) => {
  const facts = ainaCommands();
  return { ...facts, commitments: [...facts.commitments, ...rows] };
};

const change = (
  from: string,
  rows: CommitmentChange[] = [],
  removed: string[] = [],
  ends: CommitmentEnd[] = [],
): MoneyCommand => ({ kind: "changeCommitments", from, rows, removed, ends });

const changeEnds = (...ends: CommitmentEnd[]): MoneyCommand => ({ kind: "changeEnds", ends });

const rent = (ringgit: number, day: number | "last" = 1): CommitmentChange => ({
  what: "Rent",
  amount: rm(ringgit),
  day,
});

const named = (facts: CommandFacts, what: string) =>
  facts.commitments
    .filter((row) => row.what === what)
    .sort((a, b) => (a.from < b.from ? -1 : 1))
    .map((row) => [row.amount, row.day, row.from, row.until]);

const paidIn = (facts: CommandFacts, pm: number, what: string) =>
  payMonth(facts, pm).days.flatMap((day) =>
    day.items.flatMap((item) => (item.type === "out" && item.what === what ? [[day.date, item.amount]] : [])),
  );

test("a new amount counts from its date, and the row before it stays", () => {
  const facts = ainaCommands();
  const done = effects(facts, change("2026-11-25", [rent(800)]));
  assert.deepEqual(done, {
    ...NOTHING,
    inserts: [
      {
        ref: done.inserts[0].ref,
        table: "commitments",
        what: "Rent",
        amount: rm(800),
        day: 1,
        from: "2026-11-25",
        until: null,
      },
    ],
  });

  const after = applyEffects(facts, done);
  assert.deepEqual(named(after, "Rent"), [
    [rm(750), 1, "2024-03-01", null],
    [rm(800), 1, "2026-11-25", null],
  ]);
  assert.deepEqual(paidIn(after, 4, "Rent"), [["2026-11-01", rm(750)]]);
  assert.deepEqual(paidIn(after, 5, "Rent"), [["2026-12-01", rm(800)]]);
});

test("facts can be late: a change from a past pay month recounts its Kept", () => {
  const facts = ainaCommands();
  assert.equal(payMonth(facts, 3).kept, rm(300));
  const after = run(facts, change("2026-09-25", [rent(800)]));

  assert.equal(payMonth(after, 2).kept, rm(630));
  assert.equal(payMonth(after, 3).commitments, rm(1900));
  assert.equal(payMonth(after, 3).kept, rm(250));
  assert.equal(payMonth(after, 4).commitments, rm(2080));
});

test("a new day of the month is a change too", () => {
  const after = run(ainaCommands(), change("2026-11-25", [rent(750, 3)]));
  assert.deepEqual(named(after, "Rent"), [
    [rm(750), 1, "2024-03-01", null],
    [rm(750), 3, "2026-11-25", null],
  ]);
  assert.deepEqual(paidIn(after, 5, "Rent"), [["2026-12-03", rm(750)]]);
});

test("a new name comes in as a new row, ongoing", () => {
  const done = effects(ainaCommands(), change("2026-11-25", [{ what: " Insurance ", amount: rm(100), day: "last" }]));
  assert.deepEqual(
    done.inserts.map((row) => row.table === "commitments" && [row.what, row.amount, row.day, row.from, row.until]),
    [["Insurance", rm(100), "last", "2026-11-25", null]],
  );
});

test("a name keeps the spelling it already has", () => {
  const after = run(ainaCommands(), change("2026-11-25", [{ what: "RENT", amount: rm(800), day: 1 }]));
  assert.equal(after.commitments.at(-1)?.what, "Rent");
});

test("a change on a date that already has a row of that name replaces it, with no new row", () => {
  const facts = run(ainaCommands(), change("2026-11-25", [rent(800)]));
  const id = facts.commitments.at(-1)?.id ?? "";
  const done = effects(facts, change("2026-11-25", [rent(850, 3)]));
  assert.deepEqual(done, {
    ...NOTHING,
    patches: [{ table: "commitments", id, amount: rm(850), day: 3 }],
  });
});

test("already like this on this date: nothing is written", () => {
  const facts = ainaCommands();
  assert.deepEqual(effects(facts, change("2026-11-25", [rent(750)])), NOTHING);
  assert.deepEqual(effects(facts, change("2026-11-25")), NOTHING);

  const after = run(facts, change("2026-11-25", [rent(800)]));
  assert.deepEqual(effects(after, change("2026-11-25", [rent(800)])), NOTHING);
  // On a later date it reads what's in effect there, not what's in effect now.
  assert.deepEqual(effects(after, change("2026-12-25", [rent(800)])), NOTHING);
});

test("a change is read against the date it starts, so 750 from a date after 800 is a change", () => {
  const after = run(withRows(RENT_800), change("2027-01-25", [rent(750)]));
  assert.deepEqual(named(after, "Rent"), [
    [rm(750), 1, "2024-03-01", null],
    [rm(800), 1, "2027-01-01", null],
    [rm(750), 1, "2027-01-25", null],
  ]);
});

test("a change slotted before a later one runs until it", () => {
  const after = run(withRows(RENT_800), change("2026-11-25", [rent(775)]));
  assert.deepEqual(paidIn(after, 5, "Rent"), [["2026-12-01", rm(775)]]);
  assert.deepEqual(paidIn(after, 6, "Rent"), [["2027-01-01", rm(800)]]);
  const item = payMonth(after, 5)
    .days.flatMap((day) => day.items)
    .find((it) => it.type === "out" && it.what === "Rent");
  assert.equal(item?.type === "out" && item.until, "2026-12-31");
});

test("a change keeps the name's end: its newest row's", () => {
  const after = run(ainaCommands(), change("2026-11-25", [{ what: "Myvi loan", amount: rm(600), day: 5 }]));
  assert.deepEqual(named(after, "Myvi loan"), [
    [rm(550), 5, "2020-04-01", "2027-03-31"],
    [rm(600), 5, "2026-11-25", "2027-03-31"],
  ]);

  // Even when that newest row hasn't started yet.
  const later = { ...RENT_800, until: "2027-06-30" };
  const slotted = run(withRows(later), change("2026-11-25", [rent(775)]));
  assert.deepEqual(named(slotted, "Rent")[1], [rm(775), 1, "2026-11-25", "2027-06-30"]);
});

test("a name that ended before its next pay month starts a new run, and the old row stays ended", () => {
  const old: CommitmentRow = {
    id: "gym",
    what: "Gym",
    amount: rm(90),
    day: 3,
    from: "2025-01-01",
    until: "2026-01-31",
  };
  const facts = withRows(old);
  const after = run(facts, change("2026-11-25", [{ what: "Gym", amount: rm(100), day: 3 }]));
  assert.deepEqual(named(after, "Gym"), [
    [rm(90), 3, "2025-01-01", "2026-01-31"],
    [rm(100), 3, "2026-11-25", null],
  ]);

  // An end set in the same edit goes on the new row alone, so the old one can't come back to life.
  const ended = run(
    facts,
    change("2026-11-25", [{ what: "Gym", amount: rm(100), day: 3 }], [], [{ what: "Gym", until: "2027-02-28" }]),
  );
  assert.deepEqual(named(ended, "Gym"), [
    [rm(90), 3, "2025-01-01", "2026-01-31"],
    [rm(100), 3, "2026-11-25", "2027-02-28"],
  ]);
});

test("a name ended since, changed from a date it was running, is the same run", () => {
  const facts = withRows({
    id: "gym",
    what: "Gym",
    amount: rm(90),
    day: 3,
    from: "2025-01-01",
    until: "2026-10-31",
  });
  const gym = { what: "Gym", amount: rm(100), day: 3 };
  const after = run(facts, change("2026-09-25", [gym]));
  assert.deepEqual(named(after, "Gym")[1], [rm(100), 3, "2026-09-25", "2026-10-31"]);

  // It wasn't on the list, so a new end goes on the new row alone, or on the row running if nothing else changed.
  const moved = run(facts, change("2026-09-25", [gym], [], [{ what: "Gym", until: "2026-12-31" }]));
  assert.deepEqual(named(moved, "Gym"), [
    [rm(90), 3, "2025-01-01", "2026-10-31"],
    [rm(100), 3, "2026-09-25", "2026-12-31"],
  ]);
  const same = { what: "Gym", amount: rm(90), day: 3 };
  assert.deepEqual(effects(facts, change("2026-09-25", [same], [], [{ what: "Gym", until: "2026-12-31" }])).patches, [
    { table: "commitments", id: "gym", until: "2026-12-31" },
  ]);
});

test("an end on a new row doesn't reach a later row of its name that wasn't on the list", () => {
  const later: CommitmentRow = { id: "gym", what: "Gym", amount: rm(40), day: 28, from: "2027-04-25", until: null };
  const edit = (from: string) =>
    change(from, [{ what: "Gym", amount: rm(90), day: 28 }], [], [{ what: "Gym", until: "2027-06-30" }]);
  const after = run(withRows(later), edit("2026-12-25"));
  assert.deepEqual(named(after, "Gym"), [
    [rm(90), 28, "2026-12-25", "2027-06-30"],
    [rm(40), 28, "2027-04-25", null],
  ]);

  // From a date already gone it's on the list by the time it's asked again, and still nothing more is written.
  const late = run(withRows(later), edit("2026-08-25"));
  assert.deepEqual(effects(late, edit("2026-08-25")), NOTHING);
});

test("a name on the list that ends before the date: a later end carries it across", () => {
  const myvi = { what: "Myvi loan", amount: rm(600), day: 5 };
  const after = run(ainaCommands(), change("2027-04-25", [myvi], [], [{ what: "Myvi loan", until: "2027-12-31" }]));
  assert.deepEqual(named(after, "Myvi loan"), [
    [rm(550), 5, "2020-04-01", "2027-12-31"],
    [rm(600), 5, "2027-04-25", "2027-12-31"],
  ]);
  assert.deepEqual(paidIn(after, 9, "Myvi loan"), [["2027-04-05", rm(550)]]);
  assert.deepEqual(paidIn(after, 10, "Myvi loan"), [["2027-05-05", rm(600)]]);
});

test("removing ends the row the day before, and a repeat changes nothing", () => {
  const facts = ainaCommands();
  const done = effects(facts, change("2026-11-25", [], ["Rent"]));
  assert.deepEqual(done, {
    ...NOTHING,
    patches: [{ table: "commitments", id: "rent", until: "2026-11-24" }],
  });
  const after = applyEffects(facts, done);
  assert.deepEqual(paidIn(after, 4, "Rent"), [["2026-11-01", rm(750)]]);
  assert.deepEqual(paidIn(after, 5, "Rent"), []);
  assert.deepEqual(effects(after, change("2026-11-25", [], ["rent"])), NOTHING);
});

test("removing from the date a row starts takes that row away, and the one before ends the day before", () => {
  const facts = run(ainaCommands(), change("2026-11-25", [rent(800)]));
  const id = facts.commitments.at(-1)?.id ?? "";
  assert.deepEqual(effects(facts, change("2026-11-25", [], ["Rent"])), {
    ...NOTHING,
    patches: [{ table: "commitments", id: "rent", until: "2026-11-24" }],
    deletes: [{ table: "commitments", id }],
  });
});

test("removing a name with no row before the date takes every row of it, and leaves nothing to repeat", () => {
  const facts = run(ainaCommands(), change("2026-11-25", [{ what: "Insurance", amount: rm(100), day: 5 }]));
  const after = run(facts, change("2026-11-25", [], ["Insurance"]));
  assert.deepEqual(named(after, "Insurance"), []);
  assert.deepEqual(effects(after, change("2026-11-25", [], ["Insurance"])), NOTHING);
});

test("removing leaves an earlier end alone", () => {
  const facts = withRows({ id: "gym", what: "Gym", amount: rm(90), day: 3, from: "2025-01-01", until: "2026-01-31" });
  assert.deepEqual(effects(facts, change("2026-11-25", [], ["Gym"])), NOTHING);
});

test("a date that already has a row of a name that wasn't on the list takes the end with the change", () => {
  const facts = withRows({
    id: "gym",
    what: "Gym",
    amount: rm(90),
    day: 3,
    from: "2026-09-25",
    until: "2026-10-20",
  });
  const edit = change(
    "2026-09-25",
    [{ what: "Gym", amount: rm(100), day: 3 }],
    [],
    [{ what: "Gym", until: "2026-10-31" }],
  );
  assert.deepEqual(effects(facts, edit).patches, [
    { table: "commitments", id: "gym", amount: rm(100), until: "2026-10-31" },
  ]);
  assert.deepEqual(effects(run(facts, edit), edit), NOTHING);
});

test("an end that takes a name off the list writes nothing more when it's asked again", () => {
  const onDate: CommitmentRow = { id: "gym-old", what: "Gym", amount: rm(90), day: 3, from: "2026-08-25", until: null };
  const newest: CommitmentRow = { id: "gym", what: "Gym", amount: rm(95), day: 3, from: "2026-11-01", until: null };
  const edit = change(
    "2026-08-25",
    [{ what: "Gym", amount: rm(100), day: 3 }],
    [],
    [{ what: "Gym", until: "2026-11-10" }],
  );
  const after = run(withRows(onDate, newest), edit);
  assert.equal(after.commitments.find((row) => row.id === "gym")?.until, "2026-11-10");
  assert.deepEqual(effects(after, edit), NOTHING);
});

test("Ongoing beside a change on a date with a row still reaches the name's newest row", () => {
  const onDate: CommitmentRow = { ...RENT_800, id: "rent-800", from: "2026-11-25" };
  const newest: CommitmentRow = {
    ...RENT_800,
    id: "rent-900",
    amount: rm(900),
    from: "2027-03-25",
    until: "2027-05-26",
  };
  const done = effects(
    withRows(onDate, newest),
    change("2026-11-25", [rent(850)], [], [{ what: "Rent", until: null }]),
  );
  assert.deepEqual(done.patches, [
    { table: "commitments", id: "rent-800", amount: rm(850) },
    { table: "commitments", id: "rent-900", until: null },
  ]);
});

test("Ongoing means ongoing on a new row, even with an end on the row before it", () => {
  const before: CommitmentRow = {
    ...RENT_800,
    id: "rent-750",
    amount: rm(750),
    from: "2026-08-01",
    until: "2027-02-28",
  };
  const newest: CommitmentRow = {
    ...RENT_800,
    id: "rent-900",
    amount: rm(900),
    from: "2027-03-25",
    until: "2027-05-26",
  };
  const edit = change("2026-11-25", [rent(850)], [], [{ what: "Rent", until: null }]);
  const facts = ainaCommands({ commitments: [before, newest] });
  const after = run(facts, edit);
  assert.deepEqual(named(after, "Rent")[1], [rm(850), 1, "2026-11-25", null]);
  assert.deepEqual(effects(after, edit), NOTHING);

  // With no new end, a row with none takes the end of the row it follows, as the prototype does.
  const slotted = run(
    ainaCommands({ commitments: [before, { ...newest, until: null }] }),
    change("2026-11-25", [rent(850)]),
  );
  assert.deepEqual(named(slotted, "Rent")[1], [rm(850), 1, "2026-11-25", "2027-02-28"]);
});

test("an end set beside a change on a date with a row goes on the newest row alone", () => {
  const onDate: CommitmentRow = { ...RENT_800, from: "2026-11-25" };
  const newest: CommitmentRow = { ...RENT_800, id: "rent-900", amount: rm(900), from: "2027-03-25" };
  const edit = change("2026-11-25", [rent(850)], [], [{ what: "Rent", until: "2027-06-30" }]);
  assert.deepEqual(effects(withRows(onDate, newest), edit).patches, [
    { table: "commitments", id: "rent-800", amount: rm(850) },
    { table: "commitments", id: "rent-900", until: "2027-06-30" },
  ]);
});

test("a row where a moved month shows is the row on that date", () => {
  const facts = withRows({ ...RENT_800, from: "2026-11-28" });
  const moved = { ...facts, state: { ...facts.state, moved: { "2026-11-25": "2026-11-28" } } };
  assert.deepEqual(effects(moved, change("2026-11-25", [rent(850)])), {
    ...NOTHING,
    patches: [{ table: "commitments", id: "rent-800", amount: rm(850) }],
  });
});

test("an end date applies at once, on the name's newest row", () => {
  const facts = withRows(RENT_800);
  assert.deepEqual(effects(facts, changeEnds({ what: "rent", until: "2027-06-30" })), {
    ...NOTHING,
    patches: [{ table: "commitments", id: "rent-800", until: "2027-06-30" }],
  });
  const after = run(ainaCommands(), changeEnds({ what: "Myvi loan", until: "2027-06-30" }));
  assert.deepEqual(named(after, "Myvi loan"), [[rm(550), 5, "2020-04-01", "2027-06-30"]]);
});

test("Ongoing takes the end away, and several ends go together", () => {
  const done = effects(
    ainaCommands(),
    changeEnds({ what: "Myvi loan", until: null }, { what: "Phone", until: "2027-02-28" }),
  );
  assert.deepEqual(done.patches, [
    { table: "commitments", id: "myvi", until: null },
    { table: "commitments", id: "phone", until: "2027-02-28" },
  ]);
});

test("an end date asked for again writes nothing", () => {
  const facts = run(ainaCommands(), changeEnds({ what: "Phone", until: "2027-02-28" }));
  assert.deepEqual(effects(facts, changeEnds({ what: "Phone", until: "2027-02-28" })), NOTHING);
});

test("an end date before its newest row starts is refused, and takes the whole edit with it", () => {
  const facts = withRows(RENT_800);
  assert.equal(refusal(facts, changeEnds({ what: "Rent", until: "2026-11-30" })), "It can't end before it starts.");
  assert.equal(
    refusal(facts, changeEnds({ what: "Phone", until: "2027-02-28" }, { what: "Rent", until: "2026-11-30" })),
    "It can't end before it starts.",
  );
});

test("an end needs a name that's there, and a real day", () => {
  assert.equal(refusal(ainaCommands(), changeEnds({ what: "Gym", until: null })), "Gym isn't in your commitments.");
  assert.equal(refusal(ainaCommands(), changeEnds({ what: "Rent", until: "soon" })), "Pick the day it ends.");
  assert.equal(refusal(ainaCommands(), changeEnds({ what: "Rent", until: "9999-01-01" })), "Pick the day it ends.");
  assert.equal(
    refusal(ainaCommands(), change("2026-11-25", [], [], [{ what: "Gym", until: null }])),
    "Gym isn't in your commitments.",
  );
});

test("an end set beside other changes, on a name they don't touch, goes on its newest row", () => {
  const done = effects(
    withRows(RENT_800),
    change("2026-11-25", [{ what: "Phone", amount: rm(60), day: 20 }], [], [{ what: "Rent", until: "2027-06-30" }]),
  );
  assert.deepEqual(done.patches, [{ table: "commitments", id: "rent-800", until: "2027-06-30" }]);
  assert.equal(done.inserts.length, 1);
});

test("the When wheel's dates, 4 back and 6 ahead, and no others", () => {
  const facts = ainaCommands();
  assert.equal(refusal(facts, change("2026-11-16", [rent(800)])), "Pick a payday. The next one is 25 Nov.");
  assert.equal(refusal(facts, change("2027-05-25", [rent(800)])), "Pick a payday. The next one is 25 Nov.");
  assert.equal(effects(facts, change("2027-04-25", [rent(800)])).inserts.length, 1);
  assert.equal(effects(facts, change("2026-06-25", [rent(800)])).inserts.length, 1);

  const later = tickTo(facts, "2027-01-15");
  assert.equal(refusal(later, change("2026-07-25", [rent(800)])), "Pick a payday. The next one is 25 Jan.");
  assert.equal(effects(later, change("2026-08-25", [rent(800)])).inserts.length, 1);
});

test("never before the first pay month", () => {
  const facts: CommandFacts = {
    ...firstMonth("2026-11-15"),
    postings: [],
    trashed: { commitments: [], plan: [] },
  };
  assert.equal(refusal(facts, change("2026-09-25", [rent(800)])), "Pick a payday. The next one is 25 Nov.");
  assert.equal(effects(facts, change("2026-10-25", [rent(800)])).inserts.length, 1);
});

test("a change counts from where a moved month shows, asked by either date", () => {
  const moved = ainaCommands();
  const facts = { ...moved, state: { ...moved.state, moved: { "2026-11-25": "2026-11-28" } } };
  for (const from of ["2026-11-25", "2026-11-28"]) {
    assert.deepEqual(named(run(facts, change(from, [rent(800)])), "Rent")[1], [rm(800), 1, "2026-11-28", null]);
  }
});

test("each change's words, in the prototype's order", () => {
  const facts = ainaCommands();
  const row = (over: Partial<CommitmentChange>) => change("2026-11-25", [{ ...rent(800), ...over }]);
  assert.equal(refusal(facts, row({ what: "  " })), "Give it a name, like Insurance.");
  assert.equal(refusal(facts, row({ amount: 50 })), "Enter an amount in ringgit.");
  assert.equal(refusal(facts, row({ amount: 1.5 })), "Enter an amount in ringgit.");
  assert.equal(refusal(facts, row({ day: 32 })), "Pick a day of the month.");
  assert.equal(refusal(facts, row({ day: 0 })), "Pick a day of the month.");
  assert.equal(
    refusal(facts, change("2026-11-25", [rent(800), { ...rent(900), what: " rent" }])),
    "rent is already on the list.",
  );
  assert.equal(
    refusal(facts, change("2026-11-25", [rent(800)], ["RENT"])),
    "Rent can't be changed and removed at once.",
  );
  assert.equal(
    refusal(facts, change("2026-11-25", [], ["Rent"], [{ what: "rent", until: null }])),
    "rent can't be changed and removed at once.",
  );
});

test("a new row sits in effect from its date, one per name", () => {
  const after = run(withRows(RENT_800), change("2026-11-25", [rent(775)]));
  assert.equal(inEffectOn(after.commitments, "2026-11-24").get("rent")?.amount, rm(750));
  assert.equal(inEffectOn(after.commitments, "2026-12-25").get("rent")?.amount, rm(775));
  assert.equal(inEffectOn(after.commitments, "2027-01-01").get("rent")?.amount, rm(800));
  // An ended name has none.
  assert.equal(inEffectOn(after.commitments, "2027-04-01").has("myvi loan"), false);
});

test("what counts from a pay month moves with it on a new day", () => {
  const facts = run(ainaCommands(), change("2026-12-25", [rent(800)]));
  const after = run(facts, { kind: "newDay", sourceId: "salary", day: 20 });
  assert.deepEqual(named(after, "Rent")[1], [rm(800), 1, "2026-12-20", null]);
});

test("Claude's change says which names it changed; a person's posts nothing, and a no-op nothing", () => {
  const facts = ainaCommands();
  const edit = change("2026-11-25", [rent(800)], ["To Mum"], [{ what: "Phone", until: "2027-02-28" }]);
  assert.deepEqual(effects(facts, edit, "claude").notices, [
    { kind: "claude_changed", what: "Rent, To Mum and Phone", actor: "claude" },
  ]);
  assert.deepEqual(effects(facts, edit).notices, []);
  // A name it knows reads as it's kept, and a name is said once.
  assert.deepEqual(
    effects(
      facts,
      change("2026-11-25", [{ ...rent(800), what: " rent" }], [], [{ what: "RENT", until: null }]),
      "claude",
    ).notices,
    [{ kind: "claude_changed", what: "Rent", actor: "claude" }],
  );
  assert.deepEqual(effects(facts, change("2026-11-25", [{ what: "Gym ", amount: rm(90), day: 3 }]), "claude").notices, [
    { kind: "claude_changed", what: "Gym", actor: "claude" },
  ]);
  assert.deepEqual(effects(facts, change("2026-11-25", [rent(750)]), "claude"), NOTHING);
  assert.deepEqual(effects(facts, changeEnds({ what: "Phone", until: "2027-02-28" }), "claude").notices, [
    { kind: "claude_changed", what: "Phone", actor: "claude" },
  ]);
});

test("a change leaves the facts it was given alone", () => {
  const facts = ainaCommands();
  const before = JSON.stringify(facts);
  effects(facts, change("2026-11-25", [rent(800)], ["Phone"], [{ what: "To Mum", until: "2027-02-28" }]));
  assert.equal(JSON.stringify(facts), before);
});

// ---- a row fixed where it stands ------------------------------------------------------------------------------------

const fix = (id: string, over: Partial<Omit<CommitmentRow, "id">> = {}): MoneyCommand => {
  const row = { what: "Rent", amount: rm(750), day: 1, from: "2024-03-01", until: null, ...over };
  return { kind: "fixCommitment", id, ...row };
};

test("fixing a row corrects it where it stands, with no new row", () => {
  const facts = ainaCommands();
  assert.deepEqual(
    effects(
      facts,
      fix("rent", { what: "Rent room", amount: rm(700), day: "last", from: "2024-04-01", until: "2027-06-30" }),
    ),
    {
      ...NOTHING,
      patches: [
        {
          table: "commitments",
          id: "rent",
          what: "Rent room",
          amount: rm(700),
          day: "last",
          from: "2024-04-01",
          until: "2027-06-30",
        },
      ],
    },
  );
});

test("a correction changes every day it already counted on", () => {
  const facts = ainaCommands();
  const after = run(facts, fix("rent", { amount: rm(700) }));
  for (const pm of [0, 1, 2, 3, 4]) assert.equal(payMonth(after, pm).kept, payMonth(facts, pm).kept + rm(50));
});

test("a fix to what's there already writes nothing", () => {
  assert.deepEqual(effects(ainaCommands(), fix("rent")), NOTHING);
});

test("a fix's words, in the prototype's order", () => {
  const facts = ainaCommands();
  assert.equal(refusal(facts, fix("rent", { what: " ", amount: 0, from: "x" })), "Give it a name.");
  assert.equal(refusal(facts, fix("rent", { amount: 0, from: "x" })), "Enter an amount in ringgit.");
  assert.equal(refusal(facts, fix("rent", { amount: rm(1) + 0.5 })), "Enter an amount in ringgit.");
  assert.equal(refusal(facts, fix("rent", { day: 40, from: "x" })), "Pick a day of the month.");
  assert.equal(refusal(facts, fix("rent", { from: "2026-02-30" })), "Pick the day it starts.");
  assert.equal(refusal(facts, fix("rent", { from: "9999-01-01" })), "Pick the day it starts.");
  assert.equal(refusal(facts, fix("rent", { until: "2026-02-30" })), "Pick the day it ends.");
  assert.equal(refusal(facts, fix("rent", { until: "2024-02-29" })), "It can't end before it starts.");
  assert.equal(refusal(facts, fix("gone")), "That row isn't here any more.");
});

test("two rows of a name can't start on one date, so nothing has to pick between them", () => {
  const facts = withRows(RENT_800);
  assert.equal(refusal(facts, fix("rent", { from: "2027-01-01" })), "That date already has a row.");
  assert.equal(
    refusal(facts, { ...fix("rent-800", { what: " rent ", amount: rm(800), from: "2024-03-01" }) }),
    "That date already has a row.",
  );
  assert.equal(
    effects(facts, fix("rent-800", { what: "Parking", amount: rm(800), from: "2024-03-01" })).patches.length,
    1,
  );
});

test("a From a person fixes isn't put back when the payday change that moved it goes", () => {
  const facts = withRows({ ...RENT_800, from: "2027-01-25" });
  const stopped = run(facts, { kind: "stopSource", sourceId: "salary", last: "2026-10-25" });
  const added = run(stopped, {
    kind: "addSource",
    id: "job",
    name: "Job",
    amount: rm(4000),
    day: 10,
    from: "2026-12-01",
  });
  const moved = added.commitments.find((row) => row.id === "rent-800");
  assert.equal(moved?.from, "2027-02-10");

  const fixed = run(added, fix("rent-800", { amount: rm(800), from: "2027-01-15" }));
  const removed = run(fixed, { kind: "removeSource", sourceId: "job" });
  assert.equal(removed.commitments.find((row) => row.id === "rent-800")?.from, "2027-01-15");

  // A fix that leaves the date alone keeps what puts it back.
  const amountOnly = run(added, fix("rent-800", { amount: rm(850), from: "2027-02-10" }));
  const back = run(amountOnly, { kind: "removeSource", sourceId: "job" });
  const row = back.commitments.find((candidate) => candidate.id === "rent-800");
  assert.deepEqual([row?.from, row?.amount], ["2027-01-25", rm(850)]);
});

test("a fix that leaves the date alone keeps what a payday change remembers about it", () => {
  const onFirst = withRows({ ...RENT_800, from: "2027-01-01" });
  const newDay1 = run(onFirst, { kind: "newDay", sourceId: "salary", day: 1 });
  const fixed = effects(newDay1, fix("rent-800", { amount: rm(850), from: "2027-01-01" }));
  assert.equal(fixed.state, null);

  // It stays on its date, though the new day had a start on it: 25 Dec still charges the old rent.
  const back = run(applyEffects(newDay1, fixed), { kind: "newDay", sourceId: "salary", day: 25 });
  assert.equal(back.commitments.find((row) => row.id === "rent-800")?.from, "2027-01-01");
});

test("Claude's fix says which row", () => {
  assert.deepEqual(effects(ainaCommands(), fix("rent", { what: "Room" }), "claude").notices, [
    { kind: "claude_changed", what: "Room", actor: "claude" },
  ]);
  assert.deepEqual(effects(ainaCommands(), fix("rent"), "claude").notices, []);
});

test("an end set after a new day moved a row holds when that new day goes: the row keeps its dates", () => {
  const facts = withRows({ ...RENT_800, from: "2027-01-25" });
  const stopped = run(facts, { kind: "stopSource", sourceId: "salary", last: "2026-10-25" });
  const added = run(stopped, {
    kind: "addSource",
    id: "job",
    name: "Job",
    amount: rm(4000),
    day: 20,
    from: "2026-12-01",
  });
  const moved = added.commitments.find((row) => row.id === "rent-800");
  assert.equal(moved?.from, "2027-01-20");

  const ended = run(added, changeEnds({ what: "Rent", until: "2027-01-22" }));
  const removed = run(ended, { kind: "removeSource", sourceId: "job" });
  const row = removed.commitments.find((candidate) => candidate.id === "rent-800");
  assert.deepEqual([row?.from, row?.until], ["2027-01-20", "2027-01-22"]);
});

test("two rows of a name can't re-anchor onto one date: the nearer takes it and the other keeps its date", () => {
  const onNatural: CommitmentRow = { ...RENT_800, id: "natural", amount: rm(800), from: "2026-11-25" };
  const onShown: CommitmentRow = { ...RENT_800, id: "shown", amount: rm(850), from: "2026-11-28" };
  const moved = (shown: string, ...rows: CommitmentRow[]) => {
    const facts = withRows(...rows);
    return { ...facts, state: { ...facts.state, moved: { "2026-11-25": shown } } };
  };
  const froms = (facts: CommandFacts) => named(facts, "Rent").map((row) => row[2]);

  // Back to 20 Nov: the earlier goes, and the two stay in order, so 850 still takes over.
  const back = run(moved("2026-11-28", onNatural, onShown), { kind: "newDay", sourceId: "salary", day: 20 });
  assert.deepEqual(froms(back), ["2024-03-01", "2026-11-20", "2026-11-28"]);
  assert.deepEqual(paidIn(back, 5, "Rent"), [["2026-12-01", rm(850)]]);

  // Forward to 28 Nov: the later goes.
  const onShown27 = { ...onShown, from: "2026-11-27" };
  const forward = run(moved("2026-11-27", onNatural, onShown27), { kind: "newDay", sourceId: "salary", day: 28 });
  assert.deepEqual(froms(forward), ["2024-03-01", "2026-11-25", "2026-11-28"]);
});

test("a date between the two goes to the later, which has no other way to stay in its pay month", () => {
  // Rows from a day replaced and a day it replaced: 25 Jan stayed for its Until, and 1 Feb came from the new day.
  const stayed: CommitmentRow = { ...RENT_800, id: "stayed", from: "2027-01-25", until: "2027-01-31" };
  const later: CommitmentRow = { ...RENT_800, id: "later", amount: rm(850), from: "2027-02-01" };
  const facts = run(withRows(stayed), { kind: "newDay", sourceId: "salary", day: 1 });
  assert.equal(facts.commitments.find((row) => row.id === "stayed")?.from, "2027-01-25");

  const after = run(
    { ...facts, commitments: [...facts.commitments, later] },
    {
      kind: "newDay",
      sourceId: "salary",
      day: 31,
    },
  );
  assert.deepEqual(
    after.commitments.filter((row) => row.what === "Rent" && row.id !== "rent").map((row) => [row.id, row.from]),
    [
      ["stayed", "2027-01-25"],
      ["later", "2027-01-31"],
    ],
  );
});

// ---- a new day on the other side of the payday ----------------------------------------------------------------------

const rentOn28 = () => run(ainaCommands(), change("2026-11-25", [rent(750, 28)]));

test("a new day after the payday: Rent leaves once a pay month, and the figures hold", () => {
  const after = rentOn28();
  assert.deepEqual(paidIn(after, 4, "Rent"), [["2026-11-01", rm(750)]]);
  assert.deepEqual(paidIn(after, 5, "Rent"), [["2026-11-28", rm(750)]]);
  assert.deepEqual(paidIn(after, 6, "Rent"), [["2026-12-28", rm(750)]]);
  assert.deepEqual(paidIn(after, 7, "Rent"), [["2027-01-28", rm(750)]]);
  assert.equal(payMonth(after, 5).commitments, rm(2030));
  assert.equal(payMonth(after, 5).free, rm(1016));
  assert.equal(payMonth(after, 6).commitments, rm(2030));
  assert.equal(payMonth(after, 7).commitments, rm(1850));
});

test("a new day before the payday: To Mum leaves once a pay month", () => {
  const after = run(ainaCommands(), change("2026-11-25", [{ what: "To Mum", amount: rm(300), day: 10 }]));
  assert.deepEqual(paidIn(after, 4, "To Mum"), [["2026-10-25", rm(300)]]);
  assert.deepEqual(paidIn(after, 5, "To Mum"), [["2026-12-10", rm(300)]]);
  assert.deepEqual(paidIn(after, 6, "To Mum"), [["2027-01-10", rm(300)]]);
});

test("a new day from a past pay month leaves Kept as it was, and the old row recounts only what it paid", () => {
  const after = run(ainaCommands(), change("2026-09-25", [rent(750, 28)]));
  assert.equal(payMonth(after, 3).kept, rm(300));
  assert.equal(payMonth(after, 4).kept, rm(464));
  assert.deepEqual(paidIn(after, 3, "Rent"), [["2026-09-28", rm(750)]]);
  assert.deepEqual(paidIn(after, 4, "Rent"), [["2026-10-28", rm(750)]]);

  const result = applyCommand(after, { kind: "deleteRow", table: "commitments", id: "rent" }, "person");
  assert.ok(result.ok);
  assert.deepEqual(result.recounts, ["Jul", "Aug", "Sep"]);
});

test("removing a name after a new day stops it: the old row doesn't come back", () => {
  const after = run(rentOn28(), change("2026-12-25", [], ["Rent"]));
  assert.deepEqual(paidIn(after, 5, "Rent"), [["2026-11-28", rm(750)]]);
  for (const pm of [6, 7, 8]) assert.deepEqual(paidIn(after, pm, "Rent"), []);
  assert.deepEqual(payMonth(after, 6).ended, ["Rent ended 24 Dec"]);
});

test("an end date after a new day stops it, with one line where the first missed payment falls", () => {
  const after = run(rentOn28(), changeEnds({ what: "Rent", until: "2026-12-31" }));
  assert.deepEqual(paidIn(after, 6, "Rent"), [["2026-12-28", rm(750)]]);
  assert.deepEqual(paidIn(after, 7, "Rent"), []);
  assert.deepEqual(paidIn(after, 8, "Rent"), []);
  const lines = [5, 6, 7, 8, 9].flatMap((pm) => payMonth(after, pm).ended.filter((line) => line.startsWith("Rent")));
  assert.deepEqual(lines, ["Rent ended 31 Dec"]);
});

test("a payday on the 31st: a new day from 28 Feb pays the new row alone", () => {
  const on31 = run(ainaCommands(), { kind: "newDay", sourceId: "salary", day: 31 });
  const after = run(on31, change("2027-02-28", [rent(800, 31)]));
  const pm = 8;
  assert.equal(payMonth(after, pm).from, "2027-02-28");
  assert.deepEqual(paidIn(after, pm, "Rent"), [["2027-02-28", rm(800)]]);
});

test("rows of a name on one day read as they did: the newest started by each payment", () => {
  const after = run(ainaCommands(), change("2026-11-25", [rent(800)]));
  assert.deepEqual(paidIn(after, 4, "Rent"), [["2026-11-01", rm(750)]]);
  assert.deepEqual(paidIn(after, 5, "Rent"), [["2026-12-01", rm(800)]]);
});

test("an ended line shows once: a name's end is its newest row's", () => {
  const myvi = (ringgit: number, day: number) => ({ what: "Myvi loan", amount: rm(ringgit), day });
  const myviLines = (facts: CommandFacts) =>
    [5, 6, 7, 8, 9, 10, 11].flatMap((pm) =>
      payMonth(facts, pm)
        .ended.filter((line) => line.startsWith("Myvi"))
        .map((line) => [pm, line]),
    );

  // The new row takes the name's end, and its last payment is 28 Mar, so the first it misses is 28 Apr.
  const newDay = run(ainaCommands(), change("2026-11-25", [myvi(550, 28)]));
  assert.deepEqual(paidIn(newDay, 9, "Myvi loan"), [["2027-03-28", rm(550)]]);
  assert.deepEqual(paidIn(newDay, 10, "Myvi loan"), []);
  assert.deepEqual(myviLines(newDay), [[10, "Myvi loan ended 31 Mar"]]);

  // Removed: the end she asked for is the only one, and the older row's own Until says nothing.
  const changed = run(ainaCommands(), change("2026-11-25", [myvi(600, 5)]));
  const removed = run(changed, change("2026-12-25", [], ["Myvi loan"]));
  assert.deepEqual(myviLines(removed), [[6, "Myvi loan ended 24 Dec"]]);
});

// ---- two rows of a name on one date, after a re-anchor --------------------------------------------------------------

const rentRows = (facts: CommandFacts) =>
  facts.commitments
    .filter((row) => row.what === "Rent")
    .map((row) => [row.id, row.from, row.amount])
    .sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1));

const reversed = (facts: CommandFacts): CommandFacts => ({ ...facts, commitments: [...facts.commitments].reverse() });

test("a new day can't send a row back to a date another row has since taken", () => {
  const newDay = (day: number): MoneyCommand => ({ kind: "newDay", sourceId: "salary", day });
  const moved = run(withRows({ ...RENT_800, from: "2027-01-25" }), newDay(28));
  assert.equal(moved.commitments.find((row) => row.id === "rent-800")?.from, "2027-01-28");

  const fixed = run(moved, fix("rent", { amount: rm(850), from: "2027-01-25" }));
  const after = run(fixed, newDay(20));
  assert.deepEqual(rentRows(after), [
    ["rent", "2027-01-25", rm(850)],
    ["rent-800", "2027-01-28", rm(800)],
  ]);

  // The 1 Feb payment is the same however the rows are read, and each row can still be corrected.
  assert.deepEqual(paidIn(after, 7, "Rent"), [["2027-02-01", rm(800)]]);
  assert.deepEqual(paidIn(reversed(after), 7, "Rent"), [["2027-02-01", rm(800)]]);
  assert.deepEqual(effects(after, fix("rent", { amount: rm(860), from: "2027-01-25" })).patches, [
    { table: "commitments", id: "rent", amount: rm(860) },
  ]);
  assert.deepEqual(effects(after, fix("rent-800", { amount: rm(810), from: "2027-01-28" })).patches, [
    { table: "commitments", id: "rent-800", amount: rm(810) },
  ]);
});

test("removing a source can't send a row back to a date another row has since taken", () => {
  const stopped = run(withRows({ ...RENT_800, from: "2027-01-25" }), {
    kind: "stopSource",
    sourceId: "salary",
    last: "2026-10-25",
  });
  const added = run(stopped, {
    kind: "addSource",
    id: "job",
    name: "Job",
    amount: rm(3000),
    day: 10,
    from: "2026-12-01",
  });
  assert.equal(added.commitments.find((row) => row.id === "rent-800")?.from, "2027-02-10");

  const fixed = run(added, fix("rent", { amount: rm(850), from: "2027-01-25" }));
  const after = run(fixed, { kind: "removeSource", sourceId: "job" });
  assert.deepEqual(rentRows(after), [
    ["rent", "2027-01-25", rm(850)],
    ["rent-800", "2027-02-10", rm(800)],
  ]);
});

test("removing a source that set no payday moves nothing: a row on a moved pay month's shown date stays", () => {
  const tutoring: RepeatSource = {
    id: "tutoring",
    name: "Tutoring",
    day: 20,
    startsPayMonth: false,
    steps: [{ from: "2027-01-01", amount: rm(300) }],
    until: null,
    nextNatural: "2027-01-20",
  };
  const start = ainaCommands();
  const facts = {
    ...start,
    sources: [...start.sources, tutoring],
    state: { ...start.state, moved: { "2026-11-25": "2026-11-28" } },
  };
  const changed = run(facts, change("2026-11-28", [{ what: "To Mum", amount: rm(350), day: 25 }]));
  assert.deepEqual(named(changed, "To Mum")[1], [rm(350), 25, "2026-11-28", null]);
  const paid = [
    ["2026-10-25", rm(300)],
    ["2026-11-25", rm(300)],
  ];
  assert.deepEqual(paidIn(changed, 4, "To Mum"), paid);
  assert.equal(payMonth(changed, 4).commitments, rm(2330));
  assert.equal(payMonth(changed, 4).kept, rm(164));

  const done = effects(changed, { kind: "removeSource", sourceId: "tutoring" });
  assert.deepEqual(done, { ...NOTHING, sources: [{ op: "delete", id: "tutoring" }] });
  const after = applyEffects(changed, done);
  assert.deepEqual(paidIn(after, 4, "To Mum"), paid);
  assert.equal(payMonth(after, 4).commitments, rm(2330));
  assert.equal(payMonth(after, 4).kept, rm(164));
});

test("removing a new starter on the old day moves nothing: it set no payday", () => {
  const stopped = run(ainaCommands(), { kind: "stopSource", sourceId: "salary", last: "2026-10-25" });
  const added = run(stopped, {
    kind: "addSource",
    id: "job",
    name: "Job",
    amount: rm(4000),
    day: 25,
    from: "2026-12-01",
  });
  assert.deepEqual(added.state.paydays, stopped.state.paydays);

  const moved = { ...added, state: { ...added.state, moved: { "2026-11-25": "2026-11-28" } } };
  const changed = run(moved, change("2026-11-28", [{ what: "To Mum", amount: rm(350), day: 25 }]));
  const done = effects(changed, { kind: "removeSource", sourceId: "job" });
  assert.deepEqual(done, { ...NOTHING, sources: [{ op: "delete", id: "job" }] });
});

test("a removed source that set no payday leaves a row where a late month shows, past a month's end too", () => {
  const sideJob: RepeatSource = {
    id: "side",
    name: "Side job",
    day: 3,
    startsPayMonth: false,
    steps: [{ from: "2028-06-01", amount: rm(300) }],
    until: null,
    nextNatural: "2028-06-03",
  };
  const onThe29th = run(withRows({ ...RENT_800, from: "2028-03-03" }), { kind: "newDay", sourceId: "salary", day: 29 });
  const facts = {
    ...onThe29th,
    sources: [...onThe29th.sources, sideJob],
    state: { ...onThe29th.state, moved: { "2028-02-29": "2028-03-03" } },
  };
  const done = effects(facts, { kind: "removeSource", sourceId: "side" });
  assert.deepEqual(done, { ...NOTHING, sources: [{ op: "delete", id: "side" }] });
});

test("a row a rival beats to a date, when that date is also where it was: it stays, and the order holds", () => {
  const newDay = (day: number): MoneyCommand => ({ kind: "newDay", sourceId: "salary", day });
  const moved = run(withRows({ ...RENT_800, from: "2027-01-25" }), newDay(28));
  // That pay month then shows earlier, and the old row is put where it shows. Both now mean that pay month.
  const shown = { ...moved, state: { ...moved.state, moved: { "2027-01-28": "2027-01-26" } } };
  const fixed = run(shown, fix("rent", { amount: rm(850), from: "2027-01-26" }));

  const expected = [
    ["rent", "2027-01-25", rm(850)],
    ["rent-800", "2027-01-28", rm(800)],
  ];
  // Back on the 25th both would go to 25 Jan. The nearer takes it, the other stays, and the order holds.
  assert.deepEqual(rentRows(run(fixed, newDay(25))), expected);
  assert.deepEqual(rentRows(run(reversed(fixed), newDay(25))), expected);
});

test("a row going back and a row going to its new start, meeting on a date: the nearer takes it", () => {
  const near: CommitmentRow = { ...RENT_800, id: "near", amount: rm(800), from: "2027-01-28" };
  const typed: CommitmentRow = { ...RENT_800, id: "typed", amount: rm(900), from: "2027-02-25" };
  const far: CommitmentRow = { ...RENT_800, id: "far", amount: rm(850), from: "2027-02-28" };
  const base = withRows(near, typed, far);
  // The new day to replace had moved `far` from 20 Jan. The typed row stops it going on to 20 Feb.
  const anchors = [{ ref: "commitment:far", was: "2027-01-20" }];
  const entry = { from: "2026-11-28", day: 28, sourceId: "salary", after: "2026-10-25", anchors };
  const facts: CommandFacts = {
    ...base,
    state: { ...base.state, paydays: [base.state.paydays[0], entry] },
    sources: base.sources.map((source) => ({ ...source, day: 28, nextNatural: "2026-11-28" })),
  };
  const newDay: MoneyCommand = { kind: "newDay", sourceId: "salary", day: 20 };

  const expected = [
    ["far", "2027-02-28", rm(850)],
    ["near", "2027-01-20", rm(800)],
    ["rent", "2024-03-01", rm(750)],
    ["typed", "2027-02-25", rm(900)],
  ];
  assert.deepEqual(rentRows(run(facts, newDay)), expected);
  assert.deepEqual(rentRows(run(reversed(facts), newDay)), expected);
});

test("two rows going back to one date, as far from it: the later takes it", () => {
  const earlier: CommitmentRow = { ...RENT_800, id: "earlier", amount: rm(800), from: "2027-01-17" };
  const later: CommitmentRow = { ...RENT_800, id: "later", amount: rm(850), from: "2027-01-23" };
  const base = withRows(earlier, later);
  const anchors = [
    { ref: "commitment:earlier", was: "2027-01-20" },
    { ref: "commitment:later", was: "2027-01-20" },
  ];
  const entry = { from: "2026-11-28", day: 28, sourceId: "salary", after: "2026-10-25", anchors };
  const facts: CommandFacts = {
    ...base,
    state: { ...base.state, paydays: [base.state.paydays[0], entry] },
    sources: base.sources.map((source) => ({ ...source, day: 28, nextNatural: "2026-11-28" })),
  };
  const newDay: MoneyCommand = { kind: "newDay", sourceId: "salary", day: 26 };
  const expected = [
    ["earlier", "2027-01-17", rm(800)],
    ["later", "2027-01-20", rm(850)],
    ["rent", "2024-03-01", rm(750)],
  ];
  assert.deepEqual(rentRows(run(facts, newDay)), expected);
  assert.deepEqual(rentRows(run(reversed(facts), newDay)), expected);
});

test("two rows already on one date don't stop a new day, and stay where they are", () => {
  const twin: CommitmentRow = { ...RENT_800, id: "twin", amount: rm(850) };
  const after = run(withRows(RENT_800, twin), { kind: "newDay", sourceId: "salary", day: 20 });
  assert.deepEqual(rentRows(after), [
    ["rent", "2024-03-01", rm(750)],
    ["rent-800", "2027-01-01", rm(800)],
    ["twin", "2027-01-01", rm(850)],
  ]);
});

test("a fix that leaves a row's name and date alone is always allowed; moving into a taken date isn't", () => {
  const twin: CommitmentRow = { ...RENT_800, id: "twin", amount: rm(850) };
  const facts = withRows(RENT_800, twin);
  assert.deepEqual(effects(facts, fix("twin", { amount: rm(860), from: "2027-01-01" })).patches, [
    { table: "commitments", id: "twin", amount: rm(860) },
  ]);

  // The same date under a name that has a row there is a move into it.
  const parking: CommitmentRow = { ...RENT_800, id: "parking", what: "Parking" };
  const sameDate = withRows(RENT_800, parking);
  assert.equal(
    refusal(sameDate, fix("parking", { what: "Rent", amount: rm(800), from: "2027-01-01" })),
    "That date already has a row.",
  );
});
