/**
 * The scheduled job's one step (postDue in packages/shared/src/money/commands.ts): exactly one row for the source's
 * next natural date, dated where it lands, with its posting and the cursor on to the next.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { audit } from "../src/money/audit";
import { applyEffects, postDue, type MoneyInInsert } from "../src/money/commands";
import { today } from "../src/money/values";
import { ainaCommands, rm, SALARY } from "./money-fixtures";

const payday = (facts = ainaCommands({ today: "2026-11-25" })) => {
  const done = postDue(facts, "salary");
  assert.ok(done);
  return done;
};

test("a payday posts one row, its posting, and moves the cursor on", () => {
  const done = payday();
  assert.equal(done.inserts.length, 1);
  const row = done.inserts[0] as MoneyInInsert;
  assert.deepEqual(
    [row.table, row.what, row.amount, row.date, row.posting],
    ["moneyIn", "Salary", rm(3300), "2026-11-25", { sourceId: "salary", natural: "2026-11-25", kind: "repeat", of: null }],
  );
  assert.deepEqual(done.sources, [{ op: "set", source: { ...SALARY, nextNatural: "2026-12-25" }, nextDue: "2026-12-25" }]);
  assert.deepEqual([done.patches, done.deletes, done.restores, done.state, done.notices], [[], [], [], null, []]);
});

test("the posted row passes the audit, and today's figures are the same before and after", () => {
  const facts = ainaCommands({ today: "2026-11-25" });
  const after = applyEffects(facts, payday(facts));
  assert.deepEqual(audit(after), []);
  assert.deepEqual(today(after), today(facts));
});

test("a moved start dates the row where the pay month shows, and keeps its natural date", () => {
  const facts = ainaCommands({ today: "2026-11-23" });
  const moved = { ...facts, state: { ...facts.state, moved: { "2026-11-25": "2026-11-23" } } };
  const row = payday(moved).inserts[0] as MoneyInInsert;
  assert.deepEqual([row.date, row.posting.natural], ["2026-11-23", "2026-11-25"]);
});

test("the amount is the step in effect on the natural date", () => {
  const raised = { ...SALARY, steps: [...SALARY.steps, { from: "2026-11-25", amount: rm(3500) }] };
  const row = payday(ainaCommands({ today: "2026-11-25", sources: [raised] })).inserts[0] as MoneyInInsert;
  assert.equal(row.amount, rm(3500));
});

test("a stopped source posts nothing and has nothing more coming", () => {
  const stopped = { ...SALARY, until: "2026-10-25" };
  const done = postDue(ainaCommands({ today: "2026-11-25", sources: [stopped] }), "salary");
  assert.ok(done);
  assert.deepEqual(done.inserts, []);
  assert.deepEqual(done.sources, [{ op: "set", source: { ...stopped, nextNatural: null }, nextDue: null }]);
});

test("a source with no next row, or none at all, has nothing to post", () => {
  assert.equal(postDue(ainaCommands({ sources: [{ ...SALARY, nextNatural: null }] }), "salary"), null);
  assert.equal(postDue(ainaCommands(), "nobody"), null);
});

test("a row that lands after today isn't due yet", () => {
  assert.equal(postDue(ainaCommands({ today: "2026-11-24" }), "salary"), null);
});

test("catching up posts the oldest first, one at a time", () => {
  let facts = ainaCommands({ today: "2027-01-26" });
  const dates: string[] = [];
  for (let i = 0; i < 3; i++) {
    const done = payday(facts);
    dates.push((done.inserts[0] as MoneyInInsert).date);
    facts = applyEffects(facts, done);
  }
  assert.deepEqual(dates, ["2026-11-25", "2026-12-25", "2027-01-25"]);
  assert.deepEqual(audit(facts), []);
});
