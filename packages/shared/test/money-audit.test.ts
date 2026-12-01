// What must always be true of an app's money. The tick holds a source rather than build on a state that fails here, and
// a command refuses rather than write one.
import assert from "node:assert/strict";
import { test } from "node:test";

import { audit } from "../src/money/audit";
import { applyCommand, type CommandFacts, type MoneyCommand, type Posting } from "../src/money/commands";
import { rm, ainaCommands, NOTHING, run, SALARY, firstMonth } from "./money-fixtures";

const OCT_ROW = "salary-4";

const has = (facts: CommandFacts, words: RegExp) => {
  const problems = audit(facts);
  assert.ok(
    problems.some((problem) => words.test(problem)),
    `${words} in ${JSON.stringify(problems)}`,
  );
};

const withRows = (facts: CommandFacts, change: (id: string) => Partial<CommandFacts["moneyIn"][number]>) => ({
  ...facts,
  moneyIn: facts.moneyIn.map((row) => ({ ...row, ...change(row.id) })),
});

test("Aina's facts, a first month, and every command's result pass", () => {
  assert.deepEqual(audit(ainaCommands()), []);
  assert.deepEqual(audit({ ...firstMonth("2026-11-15"), postings: [], trashed: { commitments: [], plan: [] } }), []);
  const after = run(run(ainaCommands(), { kind: "moveStart", pm: 4, date: "2026-10-28" }), {
    kind: "differentAmount",
    rowId: OCT_ROW,
    got: rm(3100),
    what: "Unpaid leave",
  });
  assert.deepEqual(audit(after), []);
});

// ---- a row + its top-ups = the step on its natural date -------------------------------------------------------------

test("a row and its top-ups have to come to the step", () => {
  const facts = ainaCommands();
  has(
    withRows(facts, (id) => (id === OCT_ROW ? { amount: rm(3000) } : {})),
    /Salary on 2026-10-25 comes to RM 3,000, not RM 3,300/,
  );
  const raised: CommandFacts = {
    ...facts,
    sources: [{ ...SALARY, steps: [{ from: "2026-06-25", amount: rm(3800) }] }],
  };
  has(raised, /Salary on 2026-06-25 comes to RM 3,300, not RM 3,800/);
});

test("a top-up counts towards its row, and a one-off doesn't", () => {
  const facts = ainaCommands();
  const leave = { id: "leave", what: "Unpaid leave", amount: rm(-200), date: "2026-10-25" };
  const beside: Posting = { recordId: "leave", sourceId: "salary", natural: "2026-10-25", kind: "beside", of: OCT_ROW };
  assert.deepEqual(audit({ ...facts, moneyIn: [...facts.moneyIn, leave], postings: [...facts.postings, beside] }), []);
  const asTopUp: Posting = { ...beside, kind: "topup" };
  has(
    { ...facts, moneyIn: [...facts.moneyIn, leave], postings: [...facts.postings, asTopUp] },
    /Salary on 2026-10-25 comes to RM 3,100, not RM 3,300/,
  );
});

test("a row with no amount, or a broken one, isn't a figure", () => {
  const facts = ainaCommands();
  has(
    withRows(facts, (id) => (id === OCT_ROW ? { amount: null } : {})),
    /Salary on 2026-10-25 comes to RM 0/,
  );
  has(
    withRows(facts, (id) => (id === "logo" ? { amount: 1.5 } : {})),
    /isn't whole sen/,
  );
  // A typed row with no amount counts as 0 and is allowed.
  assert.deepEqual(audit(withRows(facts, (id) => (id === "logo" ? { amount: null } : {}))), []);
});

// ---- postings -------------------------------------------------------------------------------------------------------

test("one repeat row per source and natural date", () => {
  const facts = ainaCommands();
  const twin = { id: "twin", what: "Salary", amount: rm(3300), date: "2026-10-25" };
  has(
    {
      ...facts,
      moneyIn: [...facts.moneyIn, twin],
      postings: [
        ...facts.postings,
        { recordId: "twin", sourceId: "salary", natural: "2026-10-25", kind: "repeat", of: null },
      ],
    },
    /Salary has two rows for 2026-10-25/,
  );
});

test("a posting has its source and its row; only a one-off's row can be in the trash", () => {
  const facts = ainaCommands();
  has({ ...facts, sources: [] }, /no source/);
  has({ ...facts, moneyIn: facts.moneyIn.filter((row) => row.id !== OCT_ROW) }, /salary-4 has no row/);
  const dead: Posting = { recordId: "gone", sourceId: "salary", natural: "2026-10-25", kind: "topup", of: OCT_ROW };
  has({ ...facts, postings: [...facts.postings, dead] }, /gone has no row/);
  // The trash keeps a deleted one-off's posting until the purge.
  const trashed: Posting = { ...dead, kind: "beside" };
  assert.deepEqual(audit({ ...facts, postings: [...facts.postings, trashed] }), []);
});

test("a top-up or one-off sits beside a row the source added", () => {
  const facts = ainaCommands();
  const up = { id: "up", what: "Top-up", amount: 0, date: "2026-10-25" };
  const orphan: Posting = { recordId: "up", sourceId: "salary", natural: "2026-10-25", kind: "topup", of: "gone" };
  has({ ...facts, moneyIn: [...facts.moneyIn, up], postings: [...facts.postings, orphan] }, /up sits beside gone/);
});

// ---- where a row shows ----------------------------------------------------------------------------------------------

test("a starter row shows where its month shows, and its top-ups with it", () => {
  const facts = ainaCommands();
  has(
    withRows(facts, (id) => (id === OCT_ROW ? { date: "2026-10-28" } : {})),
    /Salary for 2026-10-25 is on 2026-10-28/,
  );
  const moved: CommandFacts = { ...facts, state: { ...facts.state, moved: { "2026-10-25": "2026-10-28" } } };
  has(moved, /Salary for 2026-10-25 is on 2026-10-25, not 2026-10-28/);

  const up = { id: "up", what: "Top-up", amount: rm(500), date: "2026-10-26" };
  const posting: Posting = { recordId: "up", sourceId: "salary", natural: "2026-10-25", kind: "topup", of: OCT_ROW };
  has(
    {
      ...facts,
      moneyIn: [...facts.moneyIn, up],
      postings: [...facts.postings, posting],
      sources: [{ ...SALARY, steps: [SALARY.steps[0], { from: "2026-10-25", amount: rm(3800) }] }],
    },
    /up is on 2026-10-26, not 2026-10-25 with its row/,
  );
});

// ---- the pay months -------------------------------------------------------------------------------------------------

test("pay months have no gaps: a moved start stays between its neighbours", () => {
  const facts = ainaCommands();
  const moved = (over: Record<string, string>): CommandFacts => ({ ...facts, state: { ...facts.state, moved: over } });
  // Past the next start, or onto it: the month after would be empty or run backwards.
  has(moved({ "2026-11-25": "2026-12-25" }), /starts on 2026-12-25, not after 2026-12-25/);
  has(moved({ "2026-11-25": "2027-01-02" }), /starts on 2026-12-25, not after 2027-01-02/);
  has(moved({ "2026-11-25": "2026-10-25" }), /starts on 2026-10-25, not after 2026-10-25/);
  // A date a new day has passed by is ignored, as the calendar ignores it.
  assert.deepEqual(audit(moved({ "2026-11-10": "2026-11-11" })), []);
});

test("a payday change always leaves a payday", () => {
  const facts = ainaCommands();
  has({ ...facts, state: { ...facts.state, paydays: [] } }, /no payday/);
});

// ---- sources --------------------------------------------------------------------------------------------------------

test("names are unique among active sources, with at most one starter", () => {
  const facts = ainaCommands();
  const other = {
    ...SALARY,
    id: "other",
    name: "salary ",
    steps: [{ from: "2026-12-01", amount: rm(100) }],
    startsPayMonth: false,
  };
  has({ ...facts, sources: [SALARY, other] }, /Two active sources are called Salary/);
  const job = { ...other, name: "Job", startsPayMonth: true };
  has({ ...facts, sources: [SALARY, job] }, /Two sources start a pay month/);
  // A stopped one can share either.
  assert.deepEqual(audit({ ...facts, sources: [SALARY, { ...other, until: "2026-12-31", nextNatural: null }] }), []);
  assert.deepEqual(audit({ ...facts, sources: [SALARY, { ...job, until: "2026-12-31", nextNatural: null }] }), []);
});

test("a source's steps are whole sen on dates of their own", () => {
  const facts = ainaCommands();
  has({ ...facts, sources: [{ ...SALARY, steps: [] }] }, /Salary has no steps/);
  const twice = [SALARY.steps[0], { from: SALARY.steps[0].from, amount: rm(3300) }];
  has({ ...facts, sources: [{ ...SALARY, steps: twice }] }, /Salary has two steps on 2026-06-25/);
  has({ ...facts, sources: [{ ...SALARY, steps: [{ from: "2026-06-25", amount: 1.5 }] }] }, /isn't whole sen/);
});

test("the cursor is past every row the source added", () => {
  const facts = ainaCommands();
  has(
    { ...facts, sources: [{ ...SALARY, nextNatural: "2026-10-25" }] },
    /Salary's next row is 2026-10-25, with a row already for 2026-10-25/,
  );
  assert.deepEqual(audit({ ...facts, sources: [{ ...SALARY, until: "2026-10-25", nextNatural: null }] }), []);
});

// ---- locked tables --------------------------------------------------------------------------------------------------

test("a commitment can't end before it starts", () => {
  const facts = ainaCommands();
  const rent = facts.commitments[0];
  has(
    { ...facts, commitments: [{ ...rent, until: "2024-02-01" }] },
    /Rent ends on 2024-02-01, before it starts on 2024-03-01/,
  );
  has({ ...facts, commitments: [{ ...rent, amount: 1.5 }] }, /isn't whole sen/);
});

test("the Plan always has a row, one per date, each an amount (or, from before revision 10, a share)", () => {
  const facts = ainaCommands();
  has({ ...facts, plan: [] }, /The Plan has no rows/);
  const row = facts.plan[0];
  has({ ...facts, plan: [row, { ...row, id: "again" }] }, /The Plan has two rows on 2026-06-25/);
  has({ ...facts, plan: [{ ...row, keep: 120 }] }, /no amount to save/);
  has({ ...facts, plan: [{ ...row, keep: 12.5 }] }, /no amount to save/);
  has({ ...facts, plan: [{ id: row.id, from: row.from, save: -1 }] }, /can't save -1 sen/);
  has({ ...facts, plan: [{ id: row.id, from: row.from, save: 12.5 }] }, /can't save 12.5 sen/);
  assert.deepEqual(audit({ ...facts, plan: [{ id: row.id, from: row.from, save: rm(254) }] }), []);
});

test("the pool is never above free", () => {
  // A first month's share can't be above the whole, whatever the dates say.
  const first = { ...firstMonth("2026-09-01"), postings: [], trashed: { commitments: [], plan: [] } };
  assert.deepEqual(audit(first), []);
  // A broken figure is one audit can see.
  const facts = ainaCommands();
  has(
    { ...facts, moneyIn: [...facts.moneyIn, { id: "nan", what: "NaN", amount: Number.NaN, date: "2026-11-01" }] },
    /isn't whole sen|isn't a figure/,
  );
});

// ---- commands -------------------------------------------------------------------------------------------------------

const NOT_SAVED = "That would leave your numbers wrong, so nothing changed.";

test("a command refuses rather than write a state the tick would reject", () => {
  const facts = withRows(ainaCommands(), (id) => (id === OCT_ROW ? { amount: rm(3000) } : {}));
  const change: MoneyCommand = { kind: "changeSave", from: "2026-11-25", save: rm(300) };
  assert.deepEqual(applyCommand(facts, change, "person"), { ok: false, refusal: NOT_SAVED });
  // Claude too.
  assert.deepEqual(applyCommand(facts, change, "claude"), { ok: false, refusal: NOT_SAVED });
});

test("a command that writes nothing writes nothing, whatever state it finds", () => {
  const facts = withRows(ainaCommands(), (id) => (id === OCT_ROW ? { amount: rm(3000) } : {}));
  const saving = { ...facts, plan: [{ id: "plan-1", from: "2026-06-25", save: rm(254) }] };
  const change: MoneyCommand = { kind: "changeSave", from: "2026-11-25", save: rm(254) };
  assert.deepEqual(applyCommand(saving, change, "person"), { ok: true, effects: NOTHING });
});

test("a command that repairs the state goes through", () => {
  // The source's own change tops the row back up to the step, so the state it leaves passes.
  const facts = withRows(ainaCommands(), (id) => (id === OCT_ROW ? { amount: rm(3000) } : {}));
  const after = run(facts, { kind: "newAmount", sourceId: "salary", from: "2026-11-25", amount: rm(3800) });
  assert.deepEqual(audit(after), []);
  const up = after.postings.find((p) => p.kind === "topup");
  assert.equal(after.moneyIn.find((row) => row.id === up?.recordId)?.amount, rm(300));
});
