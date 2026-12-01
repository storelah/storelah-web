// Deleting a commitment or Plan row says which months recount, and Undo puts it back as it was.
import assert from "node:assert/strict";
import { test } from "node:test";

import { applyCommand, type CommandFacts, type LockedTable, type MoneyCommand } from "../src/money/commands";
import { payMonth, type CommitmentRow, type PlanRow } from "../src/money/values";
import { ainaCommands, effects, NOTHING, payday, refusal, rm, run } from "./money-fixtures";

const del = (table: LockedTable, id: string): MoneyCommand => ({ kind: "deleteRow", table, id });
const restore = (table: LockedTable, id: string): MoneyCommand => ({ kind: "restoreRow", table, id });

function recounts(facts: CommandFacts, id: string) {
  const result = applyCommand(facts, del("commitments", id), "person");
  assert.ok(result.ok, result.ok ? "" : result.refusal);
  return result.recounts;
}

const RENT_800: CommitmentRow = {
  id: "rent-800",
  what: "Rent",
  amount: rm(800),
  day: 1,
  from: "2026-09-25",
  until: null,
};
const withRow = (row: CommitmentRow) => {
  const facts = ainaCommands();
  return { ...facts, commitments: [...facts.commitments, row] };
};

const FIRST: PlanRow = { id: "plan-1", from: "2026-06-25", keep: 20 };
const SECOND: PlanRow = { id: "plan-2", from: "2026-11-25", keep: 30 };

test("deleting a commitment's row goes to the trash and recounts the months it left in", () => {
  const facts = ainaCommands();
  assert.deepEqual(effects(facts, del("commitments", "phone")), {
    ...NOTHING,
    deletes: [{ table: "commitments", id: "phone" }],
  });
  assert.deepEqual(recounts(facts, "phone"), ["Jul", "Aug", "Sep", "Oct", "Nov"]);

  const after = run(facts, del("commitments", "phone"));
  assert.equal(payMonth(after, 3).kept, payMonth(facts, 3).kept + rm(50));
  assert.equal(after.commitments.length, facts.commitments.length - 1);
  assert.deepEqual(
    after.trashed.commitments.map((row) => row.id),
    ["phone"],
  );
});

test("only the months that row paid in, and the one under way counts before its payment lands", () => {
  const facts = withRow(RENT_800);
  assert.deepEqual(recounts(facts, "rent"), ["Jul", "Aug", "Sep"]);
  assert.deepEqual(recounts(facts, "rent-800"), ["Oct", "Nov"]);
  assert.deepEqual(recounts(facts, "spay"), ["Nov"]);
  assert.deepEqual(recounts(withRow({ ...RENT_800, from: "2027-01-01" }), "rent-800"), []);
});

test("two pay months can share a name, and it's said once", () => {
  const start = ainaCommands();
  const facts: CommandFacts = {
    ...start,
    state: {
      firstStart: "2026-06-10",
      setupOn: "2026-06-10",
      paydays: [payday("2026-06-10", 10), payday("2026-07-30", 30, "2026-07-10")],
      moved: {},
    },
    today: "2026-08-15",
    commitments: [{ id: "gym", what: "Gym", amount: rm(90), day: 20, from: "2026-01-01", until: "2026-07-31" }],
  };
  assert.equal(payMonth(facts, 0).name, "July");
  assert.equal(payMonth(facts, 1).name, "July");
  assert.deepEqual(recounts(facts, "gym"), ["Jul"]);
});

test("the first Plan row can't be deleted, wherever it sits in the list", () => {
  assert.equal(
    refusal(ainaCommands({ plan: [SECOND, FIRST] }), del("plan", "plan-1")),
    "The first row of your Plan can't be deleted.",
  );
  assert.equal(refusal(ainaCommands(), del("plan", "plan-1")), "The first row of your Plan can't be deleted.");
});

test("deleting a later Plan row puts Keep back and recounts no Kept", () => {
  const facts = ainaCommands({ plan: [FIRST, SECOND] });
  const result = applyCommand(facts, del("plan", "plan-2"), "person");
  assert.ok(result.ok);
  assert.deepEqual(result.effects, { ...NOTHING, deletes: [{ table: "plan", id: "plan-2" }] });
  assert.deepEqual(result.recounts, []);
  assert.equal(payMonth(facts, 5).keepPct, 30);
  assert.equal(payMonth(run(facts, del("plan", "plan-2")), 5).keepPct, 20);
});

test("deleted already, a repeat writes nothing and recounts nothing", () => {
  const facts = run(ainaCommands(), del("commitments", "phone"));
  const result = applyCommand(facts, del("commitments", "phone"), "person");
  assert.deepEqual(result, { ok: true, effects: NOTHING, recounts: [] });
  assert.deepEqual(effects(ainaCommands(), del("plan", "gone")), NOTHING);
});

test("Undo puts a commitment back as it was, with the same id and figures", () => {
  const facts = ainaCommands();
  const gone = run(facts, del("commitments", "phone"));
  assert.deepEqual(effects(gone, restore("commitments", "phone")), {
    ...NOTHING,
    restores: [{ table: "commitments", id: "phone" }],
  });
  const back = run(gone, restore("commitments", "phone"));
  assert.deepEqual(
    back.commitments.find((row) => row.id === "phone"),
    facts.commitments.find((row) => row.id === "phone"),
  );
  assert.deepEqual(back.trashed.commitments, []);
  for (const pm of [0, 1, 2, 3, 4, 5]) assert.equal(payMonth(back, pm).kept, payMonth(facts, pm).kept);
});

test("Undo puts a Plan row back as it was", () => {
  const facts = ainaCommands({ plan: [FIRST, SECOND] });
  const back = run(run(facts, del("plan", "plan-2")), restore("plan", "plan-2"));
  assert.deepEqual(back.plan, facts.plan);
  assert.deepEqual(back.trashed.plan, []);
});

test("back already, a repeat writes nothing", () => {
  assert.deepEqual(effects(ainaCommands(), restore("commitments", "phone")), NOTHING);
  assert.deepEqual(effects(ainaCommands(), restore("plan", "plan-1")), NOTHING);
});

test("a row the trash has let go can't come back", () => {
  assert.equal(refusal(ainaCommands(), restore("commitments", "gone")), "That row can't come back now.");
  assert.equal(refusal(ainaCommands(), restore("plan", "gone")), "That row can't come back now.");
  // Each table reads its own trash.
  const gone = run(ainaCommands(), del("commitments", "phone"));
  assert.equal(refusal(gone, restore("plan", "phone")), "That row can't come back now.");
});

test("Undo can't land on a date that has since had a row put on it", () => {
  const gone = run(ainaCommands({ plan: [FIRST, SECOND] }), del("plan", "plan-2"));
  const taken = run(gone, { kind: "changeSave", from: "2026-11-25", save: rm(400) });
  assert.equal(refusal(taken, restore("plan", "plan-2")), "That date already has a row.");

  const noRent = run(withRow(RENT_800), del("commitments", "rent-800"));
  const again = run(noRent, {
    kind: "changeCommitments",
    from: "2026-09-25",
    rows: [{ what: "Rent", amount: rm(820), day: 1 }],
    removed: [],
    ends: [],
  });
  assert.equal(refusal(again, restore("commitments", "rent-800")), "That date already has a row.");
});

test("another name on the date is no clash", () => {
  const facts = withRow({ ...RENT_800, what: "Water", id: "water", from: "2023-06-01" });
  const gone = run(facts, del("commitments", "phone"));
  assert.deepEqual(effects(gone, restore("commitments", "phone")).restores, [{ table: "commitments", id: "phone" }]);
});

test("Claude's delete and Undo say which row", () => {
  const claude = (what: string) => [{ kind: "claude_changed", what, actor: "claude" }];
  const facts = ainaCommands({ plan: [FIRST, SECOND] });
  assert.deepEqual(effects(facts, del("commitments", "phone"), "claude").notices, claude("Phone"));
  assert.deepEqual(effects(facts, del("plan", "plan-2"), "claude").notices, claude("Plan"));
  const gone = run(facts, del("commitments", "phone"), "claude");
  assert.deepEqual(effects(gone, restore("commitments", "phone"), "claude").notices, claude("Phone"));
  assert.deepEqual(effects(gone, del("commitments", "phone"), "claude").notices, []);
});

test("a deleted row leaves the facts it was given alone", () => {
  const facts = ainaCommands();
  const before = JSON.stringify(facts);
  run(facts, del("commitments", "phone"));
  assert.equal(JSON.stringify(facts), before);
});
