// Commitments: what a person changes from a pay month, and an end date, which applies at once. Figures are Aina's.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  applyCommand,
  applyEffects,
  type Actor,
  type CommandFacts,
  type CommitmentChange,
  type CommitmentEnd,
  type MoneyCommand,
  type MoneyEffects,
} from "../src/money/commands";
import { inEffectOn, payMonth, type CommitmentRow } from "../src/money/values";
import { ainaCommands, firstMonth, rm, tickTo } from "./money-fixtures";

const NOTHING: MoneyEffects = {
  inserts: [],
  patches: [],
  deletes: [],
  restores: [],
  sources: [],
  state: null,
  notices: [],
};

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

  // A new end moves it along with the new row.
  const moved = run(facts, change("2026-09-25", [gym], [], [{ what: "Gym", until: "2026-12-31" }]));
  assert.deepEqual(named(moved, "Gym"), [
    [rm(90), 3, "2025-01-01", "2026-12-31"],
    [rm(100), 3, "2026-09-25", "2026-12-31"],
  ]);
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
