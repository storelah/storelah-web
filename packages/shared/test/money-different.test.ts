// "It was a different amount": a one-off a person adds beside a row the app added, which is never edited
// (template-foundation.md, section 4). Figures marked golden come from running poc.html.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { CommandFacts, MoneyCommand, MoneyInInsert } from "../src/money/commands";
import { expectedRows, type RepeatSource } from "../src/money/schedule";
import { payMonth } from "../src/money/values";
import { ainaCommands, effects, NOTHING, refusal, rm, run, tickTo } from "./money-fixtures";

const OCT = 4;
const OCT_ROW = "salary-4";

const different = (got: number, rowId = OCT_ROW, what = "Unpaid leave"): MoneyCommand => ({
  kind: "differentAmount",
  rowId,
  got,
  what,
});

const onlyRow = (facts: CommandFacts, command: MoneyCommand): MoneyInInsert => {
  const { inserts } = effects(facts, command);
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].table, "moneyIn");
  return inserts[0] as MoneyInInsert;
};

/** The row it added, in the facts. */
const added = (facts: CommandFacts) => {
  const posting = facts.postings.filter((p) => p.kind === "beside").at(-1);
  const row = facts.moneyIn.find((candidate) => candidate.id === posting?.recordId);
  assert.ok(posting && row);
  return { posting, row };
};

test("got 3,100 on 3,300: a −200 row beside it, a typed row, and the next row is still 3,300", () => {
  const facts = ainaCommands();
  const done = effects(facts, different(rm(3100)));
  assert.deepEqual(done, {
    ...NOTHING,
    inserts: [
      {
        ref: "beside:salary-4",
        table: "moneyIn",
        what: "Unpaid leave",
        amount: rm(-200),
        date: "2026-10-25",
        posting: { sourceId: "salary", natural: "2026-10-25", kind: "beside", of: OCT_ROW },
      },
    ],
  });

  const after = run(facts, different(rm(3100)));
  // App rows are never edited.
  assert.equal(after.moneyIn.find((row) => row.id === OCT_ROW)?.amount, rm(3300));
  // Golden.
  const nov = payMonth(after, OCT);
  assert.deepEqual([nov.moneyIn, nov.kept], [rm(3100), rm(264)]);
  assert.equal(Math.round(nov.free / nov.length), 2761);
  assert.equal(payMonth(after, OCT + 1).moneyIn, rm(3300));
  // It isn't carried: the next row is what the step says.
  assert.deepEqual(
    expectedRows(after.sources, after.state, "2026-11-16", "2026-12-24").map((row) => row.amount),
    [rm(3300)],
  );
  assert.equal(tickTo(after, "2026-11-25").moneyIn.at(-1)?.amount, rm(3300));
});

test("asked again, the difference is 0 and nothing is written", () => {
  const after = run(ainaCommands(), different(rm(3100)));
  assert.deepEqual(effects(after, different(rm(3100))), NOTHING);
  assert.deepEqual(effects(ainaCommands(), different(rm(3300))), NOTHING);
});

test("what she got can be more, and a second one-off is against the first", () => {
  const facts = ainaCommands();
  assert.equal(onlyRow(facts, different(rm(3500))).amount, rm(200));
  const after = run(facts, different(rm(3100)));
  assert.equal(onlyRow(after, different(rm(3000))).amount, rm(-100));
  assert.equal(onlyRow(after, different(rm(3400))).amount, rm(300));
});

test("she can have got nothing at all", () => {
  assert.equal(onlyRow(ainaCommands(), different(0)).amount, rm(-3300));
});

test("a side source's row works the same", () => {
  const tutoring: RepeatSource = {
    id: "tutoring",
    name: "Tutoring",
    day: 20,
    startsPayMonth: false,
    steps: [{ from: "2026-10-01", amount: rm(300) }],
    until: null,
    nextNatural: "2026-11-20",
  };
  const facts = ainaCommands();
  const withSide: CommandFacts = {
    ...facts,
    sources: [...facts.sources, tutoring],
    moneyIn: [...facts.moneyIn, { id: "tut", what: "Tutoring", amount: rm(300), date: "2026-10-20" }],
    postings: [
      ...facts.postings,
      { recordId: "tut", sourceId: "tutoring", natural: "2026-10-20", kind: "repeat", of: null },
    ],
  };
  const row = onlyRow(withSide, different(rm(250), "tut", "Less this month"));
  assert.deepEqual(
    [row.amount, row.date, row.posting.sourceId, row.posting.natural, row.posting.of],
    [rm(-50), "2026-10-20", "tutoring", "2026-10-20", "tut"],
  );
});

test("tapped on its top-up, it's the same row: net counts the top-ups, and the one-off goes on the row", () => {
  const raised = run(ainaCommands(), { kind: "newAmount", sourceId: "salary", from: "2026-10-25", amount: rm(3800) });
  const upId = raised.postings.find((p) => p.kind === "topup")?.recordId ?? "";
  for (const rowId of [OCT_ROW, upId]) {
    const row = onlyRow(raised, different(rm(3600), rowId));
    assert.equal(row.amount, rm(-200));
    assert.equal(row.posting.of, OCT_ROW);
    assert.equal(row.date, "2026-10-25");
  }
});

test("a one-off stays out of row + top-ups = step: a raise tops up against the step", () => {
  // Golden: 3,800 from that row adds +500, not +700.
  const after = run(run(ainaCommands(), different(rm(3100))), {
    kind: "newAmount",
    sourceId: "salary",
    from: "2026-10-25",
    amount: rm(3800),
  });
  const up = after.postings.find((p) => p.kind === "topup");
  assert.equal(after.moneyIn.find((row) => row.id === up?.recordId)?.amount, rm(500));
  assert.equal(payMonth(after, OCT).moneyIn, rm(3600));
});

test("deleted, she can say it again: net sums live rows only", () => {
  const after = run(ainaCommands(), different(rm(3100)));
  const { row } = added(after);
  // The record route takes it to the trash. Its posting waits there with it until the purge.
  const deleted: CommandFacts = { ...after, moneyIn: after.moneyIn.filter((other) => other.id !== row.id) };
  assert.equal(onlyRow(deleted, different(rm(3100))).amount, rm(-200));
  const purged: CommandFacts = { ...deleted, postings: deleted.postings.filter((p) => p.recordId !== row.id) };
  assert.equal(onlyRow(purged, different(rm(3100))).amount, rm(-200));
});

test("its date edited, the link has gone: a move leaves it behind, and it counts no more against the row", () => {
  const after = run(ainaCommands(), different(rm(3100)));
  const { row } = added(after);
  // The record route drops the link in the same transaction.
  const edited: CommandFacts = {
    ...after,
    moneyIn: after.moneyIn.map((other) => (other.id === row.id ? { ...other, date: "2026-10-26" } : other)),
    postings: after.postings.filter((p) => p.recordId !== row.id),
  };
  const moved = run(edited, { kind: "moveStart", pm: OCT, date: "2026-10-28" });
  assert.equal(moved.moneyIn.find((other) => other.id === row.id)?.date, "2026-10-26");
  assert.equal(moved.moneyIn.find((other) => other.id === OCT_ROW)?.date, "2026-10-28");
  assert.equal(onlyRow(edited, different(rm(3100))).amount, rm(-200));
});

test("a one-off on the row's date moves with it, and a new one lands on the row's shown date", () => {
  // Golden: the one-off and top-up go along.
  const facts = ainaCommands();
  const withOneOff = run(facts, different(rm(3100)));
  const raised = run(withOneOff, { kind: "newAmount", sourceId: "salary", from: "2026-10-25", amount: rm(3800) });
  const moved = run(raised, { kind: "moveStart", pm: OCT, date: "2026-10-27" });
  const onRow = moved.postings.filter((p) => p.of === OCT_ROW).map((p) => p.recordId);
  assert.deepEqual(
    moved.moneyIn.filter((row) => onRow.includes(row.id)).map((row) => [row.what, row.date, row.amount]),
    [
      ["Unpaid leave", "2026-10-27", rm(-200)],
      ["Top-up", "2026-10-27", rm(500)],
    ],
  );
  assert.equal(onlyRow(moved, different(rm(3500))).date, "2026-10-27");
});

test("a stopped source's row can still have one beside it", () => {
  const stopped = run(ainaCommands(), { kind: "stopSource", sourceId: "salary", last: "2026-09-25" });
  // Row 3,300 and top-up −3,300 come to nothing, and she got 200 anyway.
  assert.equal(onlyRow(stopped, different(rm(200))).amount, rm(200));
});

test("only a row the app added: a typed row is corrected directly", () => {
  const facts = ainaCommands();
  const typed = "You added this row, so you can just correct it.";
  assert.equal(refusal(facts, different(rm(100), "logo")), typed);
  const { row } = added(run(facts, different(rm(3100))));
  assert.equal(refusal(run(facts, different(rm(3100))), different(rm(100), row.id)), typed);
  assert.equal(refusal(facts, different(rm(100), "gone")), "That row isn't here any more.");
});

test("what she got is a figure, and it's for something", () => {
  const facts = ainaCommands();
  assert.equal(refusal(facts, different(rm(-1))), "Enter what you got.");
  assert.equal(refusal(facts, different(0.5)), "Enter what you got.");
  assert.equal(refusal(facts, different(Number.NaN)), "Enter what you got.");
  assert.equal(refusal(facts, different(rm(1_000_000))), "Enter what you got.");
  assert.equal(refusal(facts, different(rm(3100), OCT_ROW, "   ")), "Say what it was for.");
  assert.equal(onlyRow(facts, different(rm(3100), OCT_ROW, "  Unpaid leave ")).what, "Unpaid leave");
  // The field's own limit: six figures.
  assert.equal(onlyRow(facts, different(rm(999_999))).amount, rm(999_999 - 3300));
});

test("a person's one-off posts no notice; Claude's says so, and the row is still a typed one", () => {
  const facts = ainaCommands();
  assert.deepEqual(effects(facts, different(rm(3100)), "person").notices, []);
  const done = effects(facts, different(rm(3100)), "claude");
  assert.deepEqual(done.notices, [{ kind: "claude_changed", what: "Salary", actor: "claude" }]);
  assert.equal((done.inserts[0] as MoneyInInsert).posting.kind, "beside");
  assert.deepEqual(effects(facts, different(rm(3300)), "claude"), NOTHING);
});
