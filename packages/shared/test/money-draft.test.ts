// What "Change your numbers" opens on and what it sends: the phone's half of the prototype's change flows.
import assert from "node:assert/strict";
import { test } from "node:test";

import { previewChange } from "../src/money/commands";
import { commitmentDraft, nextLandingLine, openChange, sourceAmount, sourcesLine, stopWheel, startWheel, whenWheel, type DraftCommitment } from "../src/money/draft";
import { ainaCommands, rm, run, TODAY } from "./money-fixtures";

const opened = () => openChange(ainaCommands());
const rows = (list: DraftCommitment[]) => list.map((c) => `${c.what} ${c.amount / 100}`);

test("it opens on next pay month's money in, its savings and commitments", () => {
  const o = opened();
  assert.equal(o.moneyIn, rm(3300));
  assert.equal(o.save, rm(254));
  assert.deepEqual(rows(o.commits).sort(), ["Myvi loan 550", "PTPTN 200", "Phone 50", "Rent 750", "SPayLater 180", "To Mum 300"]);
});

test("its savings are the plan's set amount, never the less a month with less left puts away", () => {
  const facts = ainaCommands();
  const plan = facts.plan.map((row) => ({ ...row, save: rm(5000) }));
  const o = openChange({ ...facts, plan });
  assert.equal(o.save, rm(5000));
  // Next month has less left than that: its figure is capped, the plan is not.
  assert.ok(o.moneyIn < rm(5000));
});

test("a name's end is its newest row's, even when that row hasn't started", () => {
  const facts = run(ainaCommands(), { kind: "changeCommitments", from: "2026-12-25", rows: [{ what: "Rent", amount: rm(800), day: 1 }], removed: [], ends: [{ what: "Rent", until: "2027-03-31" }] });
  const rent = openChange(facts).commits.find((c) => c.what === "Rent");
  assert.equal(rent?.amount, rm(750));
  assert.equal(rent?.until, "2027-03-31");
});

test("only what changed goes in the command", () => {
  const base = opened().commits;
  const none = commitmentDraft(base, base);
  assert.deepEqual(none, { rows: [], removed: [], ends: [] });

  const changed = base.filter((c) => c.what !== "PTPTN").map((c) => (c.what === "Rent" ? { ...c, amount: rm(800) } : c.what === "Phone" ? { ...c, until: "2027-01-31" } : c));
  const added = [...changed, { what: "Gym", amount: rm(90), day: 15 as const, until: null }];
  assert.deepEqual(commitmentDraft(base, added), {
    rows: [{ what: "Rent", amount: rm(800), day: 1 }, { what: "Gym", amount: rm(90), day: 15 }],
    removed: ["PTPTN"],
    ends: [{ what: "Phone", until: "2027-01-31" }],
  });
});

test("the When wheel: four pay months back and six ahead, a Plan from next payday on", () => {
  const facts = ainaCommands();
  const money = whenWheel(facts, "commitments");
  // Aina's first pay month is four back, so all four are there.
  assert.equal(money.length, 11);
  assert.deepEqual(money.slice(3, 6).map((o) => o.label), ["25 Sep 2026", "25 Oct · Last payday", "25 Nov · Next payday"]);
  assert.equal(money[money.length - 1].label, "25 Apr 2027");

  const plan = whenWheel(facts, "plan");
  assert.equal(plan.length, 6);
  assert.equal(plan[0].label, "25 Nov · Next payday");
  assert.equal(money[money.findIndex((o) => o.label.endsWith("Next payday"))].pm, plan[0].pm);
});

test("the When wheel starts no earlier than the first pay month", () => {
  const facts = ainaCommands();
  const moved = { ...facts, today: "2026-07-01" };
  const wheel = whenWheel(moved, "commitments");
  assert.equal(wheel[0].pm, 0);
  assert.equal(wheel[0].label, "25 Jun · Last payday");
});

test("a When row previews against the engine", () => {
  const facts = ainaCommands();
  const next = whenWheel(facts, "plan")[0];
  const p = previewChange(facts, { kind: "changeSave", save: rm(400) }, next.pm);
  assert.equal(p.from, "2026-11-25");
  assert.equal(p.perDayLabel, "a day from 25 Nov");
});

test("the start wheel holds each date the month can move to, and where it stands", () => {
  const facts = ainaCommands();
  const pm = 4;
  const wheel = startWheel(facts, pm);
  assert.equal(wheel.dates[0], "2026-09-26");
  assert.equal(wheel.dates[wheel.dates.length - 1], TODAY);
  assert.equal(wheel.dates[wheel.start], "2026-10-25");
  assert.equal(wheel.title, "When did November start?");
  assert.match(wheel.changes, /changes too\.$/);
  assert.equal(startWheel(facts, 5).title, "When does December start?");
});

test("the stop wheel lists what a source added, newest first, and what stopping there changes", () => {
  const facts = ainaCommands();
  const wheel = stopWheel(facts, "salary");
  assert.deepEqual(wheel.map((o) => o.label).slice(0, 2), ["25 Oct 2026", "25 Sep 2026"]);
  assert.equal(wheel[0].changes, "");
  assert.equal(wheel[1].changes, "Kept in Nov changes too.");
  assert.equal(wheel[2].changes, "Kept in Oct and Nov changes too.");
});

test("what a source shows and how What's changed? words them", () => {
  const facts = ainaCommands();
  assert.equal(sourceAmount(facts, facts.sources[0]), rm(3300));
  assert.equal(sourcesLine(facts), "Salary RM 3,300");
  const stopped = { ...facts, sources: facts.sources.map((s) => ({ ...s, until: "2026-10-25" })) };
  assert.equal(sourcesLine(stopped), "Salary stopped");
  assert.equal(sourcesLine({ ...facts, sources: [] }), "Nothing yet");
});

test("a new day says when the next row lands", () => {
  const facts = ainaCommands();
  const salary = facts.sources[0];
  assert.equal(nextLandingLine(facts, salary, 10), "Next pay lands on **10 Dec**. This pay month runs 25 Oct → 9 Dec.");
  assert.equal(nextLandingLine(facts, { ...salary, startsPayMonth: false }, 28), "Next lands on **28 Nov**.");
});
