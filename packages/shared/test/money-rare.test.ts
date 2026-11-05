// The seven rare combinations that misbehave in poc.html and must be right here (template-foundation.md, section 4).
import assert from "node:assert/strict";
import { test } from "node:test";

import { naturalStart } from "../src/money/calendar";
import { applyCommand, applyEffects, type CommandFacts, type MoneyCommand } from "../src/money/commands";
import { amountOn, expectedRows, type RepeatSource } from "../src/money/schedule";
import { payMonth } from "../src/money/values";
import { ainaCommands, rm, SALARY, tickTo } from "./money-fixtures";

function run(facts: CommandFacts, command: MoneyCommand): CommandFacts {
  const result = applyCommand(facts, command, "person");
  assert.ok(result.ok, result.ok ? "" : result.refusal);
  return applyEffects(facts, result.effects);
}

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
