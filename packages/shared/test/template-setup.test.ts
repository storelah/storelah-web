import assert from "node:assert/strict";
import { test } from "node:test";

import { formatValue } from "../src/blocks/bind";
import { checkAnswers, engineStart, fillComponents, readyAmounts, setupMoney, setupRows, setupText, setupValue, setupValues } from "../src/templates/setup";
import type { TemplateSpec } from "../src/templates/spec";
import { AINA_ANSWERS, EXPENSES_LATER, EXPENSES_V2 } from "./expenses-v2";

const setup = EXPENSES_V2.setup!;
const refused = (answers: unknown) => {
  const r = checkAnswers(setup, answers);
  return r.ok ? null : { step: r.step, error: r.error };
};

test("Aina's answers pass, and setup's values come from them", () => {
  const r = checkAnswers(setup, AINA_ANSWERS);
  assert.ok(r.ok);
  // What's left after commitments, and what saving RM 254 of it leaves to spend.
  assert.deepEqual(r.values, { left: 1270, toSpend: 1016 });
  assert.equal(r.answers.salary, 3300);
});

test("Later's answers (round 93) pass setup's checks: RM 3,000 on the 25th, nothing committed or saved", () => {
  const r = checkAnswers(setup, EXPENSES_LATER, "2026-12-06");
  assert.ok(r.ok);
  assert.equal(r.currency, "MYR");
  assert.deepEqual(r.answers, { salary: 3000, payday: 25, commitments: [], save: 0 });
  assert.deepEqual(r.values, { left: 3000, toSpend: 3000 });
  const money = setupMoney(EXPENSES_V2, r, "2026-12-06");
  assert.ok(money);
  assert.deepEqual([money.keepAmount, money.free, money.from, money.to], [0, 3000, "2026-11-25", "2026-12-24"]);
});

test("each step's own rules, in the prototype's words", () => {
  assert.deepEqual(refused({ ...AINA_ANSWERS, salary: 499 }), { step: "salary", error: "At least RM 500 a month." });
  assert.deepEqual(refused({ ...AINA_ANSWERS, salary: 100_001 }), { step: "salary", error: "No more than RM 100,000 a month." });
  assert.deepEqual(refused({ ...AINA_ANSWERS, salary: "lots" }), { step: "salary", error: "At least RM 500 a month." });
  assert.deepEqual(refused({ ...AINA_ANSWERS, payday: 32 }), { step: "payday", error: "Pick a day." });
  assert.equal(refused({ ...AINA_ANSWERS, payday: "last" }), null);
  const rows = AINA_ANSWERS.commitments;
  assert.deepEqual(refused({ ...AINA_ANSWERS, commitments: [...rows, { what: " rent ", amount: 10, day: 1 }] }), { step: "commits", error: "rent is already on the list." });
  assert.deepEqual(refused({ ...AINA_ANSWERS, commitments: [{ what: "", amount: 10, day: 1 }] }), { step: "commits", error: "Give it a name, like Insurance." });
  assert.deepEqual(refused({ ...AINA_ANSWERS, commitments: [{ what: "Gym", amount: 0, day: 1 }] }), { step: "commits", error: "Enter an amount in ringgit." });
  assert.deepEqual(refused({ ...AINA_ANSWERS, commitments: [{ what: "Gym", amount: 50, day: 0 }] }), { step: "commits", error: "Pick a day." });
  assert.deepEqual(refused({ ...AINA_ANSWERS, commitments: "none" }), { step: "commits", error: "Give it a name, like Insurance." });
  assert.equal(refused({ ...AINA_ANSWERS, commitments: [] }), null);
  // Revision 10: the savings are a whole amount, from nothing up; never a share.
  assert.deepEqual(refused({ ...AINA_ANSWERS, save: "lots" }), { step: "save", error: "Enter how much to save each month, in ringgit." });
  assert.deepEqual(refused({ ...AINA_ANSWERS, save: -1 }), { step: "save", error: "Enter how much to save each month, in ringgit." });
  assert.deepEqual(refused({ ...AINA_ANSWERS, save: 254.5 }), { step: "save", error: "Enter how much to save each month, in ringgit." });
  assert.equal(refused({ ...AINA_ANSWERS, save: 0 }), null);
});

test("a commitment's end is a real date on or after the first start, or none", () => {
  const ends = (until: unknown, today = "2026-11-15") => {
    const r = checkAnswers(setup, { ...AINA_ANSWERS, commitments: [{ what: "Gym", amount: 50, day: 5, until }] }, today);
    return r.ok ? (r.answers.commitments as Record<string, unknown>[])[0].until : { step: r.step, error: r.error };
  };
  // Her last payday was 25 Oct, the first start.
  assert.equal(ends("2027-01-31"), "2027-01-31");
  assert.equal(ends("2026-10-25"), "2026-10-25");
  assert.equal(ends(undefined), undefined);
  assert.equal(ends(null), undefined);
  assert.equal(ends(""), undefined);
  assert.deepEqual(ends("2026-10-01"), { step: "commits", error: "It can't end before it starts." });
  assert.deepEqual(ends("garbage"), { step: "commits", error: "Pick the day it ends, or none." });
  assert.deepEqual(ends("2027-02-30"), { step: "commits", error: "Pick the day it ends, or none." });
  assert.deepEqual(ends(20270131), { step: "commits", error: "Pick the day it ends, or none." });
});

test("setup's checks run on the server: left above 0, and the savings no more than it", () => {
  assert.deepEqual(refused({ ...AINA_ANSWERS, salary: 2030 }), { step: "commits", error: "Your commitments come to more than your salary." });
  assert.equal(refused({ ...AINA_ANSWERS, salary: 2031, save: 1 }), null);
  assert.deepEqual(refused({ ...AINA_ANSWERS, save: 1271 }), { step: "save", error: "More than what's left after commitments." });
  assert.equal(refused({ ...AINA_ANSWERS, save: 1270 }), null);
});

test("the savings step's ready amounts: shares of what's left, each to its leading digit (board readyAmounts)", () => {
  assert.deepEqual(readyAmounts(1270, [0.1, 0.25, 0.4, 0.6]), [100, 300, 500, 800]);
  assert.deepEqual(readyAmounts(3000, [0.1, 0.25, 0.4, 0.6]), [300, 800, 1000, 2000]);
  // None twice, none above what's left, none at nothing.
  assert.deepEqual(readyAmounts(12, [0.1, 0.25, 0.4, 0.6]), [1, 3, 5, 7]);
  assert.deepEqual(readyAmounts(2, [0.1, 0.25, 0.4, 0.6]), [1]);
  assert.deepEqual(readyAmounts(0, [0.1, 0.25]), []);
});

test("the first month starts on her last payday", () => {
  const ids = ["s1"];
  const start = engineStart(EXPENSES_V2.engine!, checkOk(), "2026-11-15", () => ids.shift()!);
  assert.equal(start.firstStart, "2026-10-25");
  assert.deepEqual(start.state, { firstStart: "2026-10-25", setupOn: "2026-11-15", paydays: [{ from: "2026-10-25", day: 25, sourceId: "s1", anchors: [] }], moved: {}, currency: "MYR" });
  assert.deepEqual(start.sources, [{ id: "s1", name: "Salary", day: 25, startsPayMonth: true, steps: [{ from: "2026-10-25", amount: 330_000 }], until: null, nextNatural: "2026-10-25" }]);
  // Set up on payday itself: today is the first start.
  assert.equal(engineStart(EXPENSES_V2.engine!, checkOk(), "2026-11-25", () => "s").firstStart, "2026-11-25");
  // "Last day" falls on the month's last day.
  assert.equal(engineStart(EXPENSES_V2.engine!, checkOk({ payday: "last" }), "2026-11-15", () => "s").firstStart, "2026-10-31");
});

test("setup's writes put the answers in rows, with the engine's first start", () => {
  const rows = setupRows(EXPENSES_V2, checkOk(), "2026-10-25");
  assert.deepEqual(rows.find((r) => r.table === "plan")?.data, { from: "2026-10-25", save: 254 });
  const commitments = rows.filter((r) => r.table === "commitments").map((r) => r.data);
  assert.equal(commitments.length, 6);
  // A commitment's day is text, as the table keeps it.
  assert.deepEqual(commitments[0], { what: "Rent", amount: 750, day: "1", from: "2026-10-25" });
  assert.equal(commitments[5].day, "last");
});

test("a no-engine setup sets a card's config from an answer", () => {
  const components: TemplateSpec["components"] = [{ type: "widget", version: 1, title: "Cost per visit", config: { collection: "lifts", kind: "cost_per_use", cost: "$answers.membership", currency: "MYR" } }];
  const filled = fillComponents(components, { membership: 180 });
  assert.equal((filled[0].config as { cost: number }).cost, 180);
  assert.equal((components[0].config as { cost: string }).cost, "$answers.membership");
});

function checkOk(change: Record<string, unknown> = {}) {
  const r = checkAnswers(setup, { ...AINA_ANSWERS, ...change });
  assert.ok(r.ok, r.ok ? "" : r.error);
  return r;
}

test("the Ready screen's figures come from the money engine, on the first pay month", () => {
  const checked = checkAnswers(setup, AINA_ANSWERS);
  assert.ok(checked.ok);
  const money = setupMoney(EXPENSES_V2, checked, "2026-11-15");
  assert.ok(money);
  assert.equal(formatValue(money.perDay, "rm"), "RM 33");
  assert.equal(money.keepAmount, 254);
  assert.equal(money.free, 1016);
  assert.deepEqual([money.from, money.to, money.days], ["2026-10-25", "2026-11-24", 31]);
});

test("Ready's rows add up on the engine's first month, with a commitment that ends before it lands", () => {
  // Gym lands on the 1st, and ends on 28 Oct: the first month (25 Oct to 24 Nov) has no Gym in it.
  const checked = checkAnswers(setup, { ...AINA_ANSWERS, commitments: [...AINA_ANSWERS.commitments, { what: "Gym", amount: 100, day: 1, until: "2026-10-28" }] }, "2026-11-15");
  assert.ok(checked.ok);
  const money = setupMoney(EXPENSES_V2, checked, "2026-11-15")!;
  assert.equal(money.commitments, 2030);
  assert.equal(money.left, 1270);
  const ready = setup.steps.find((s) => s.kind === "summary")!;
  assert.ok(ready.kind === "summary");
  const scope = { answers: checked.answers, values: checked.values, money };
  // "Your numbers": the salary's bar is its commitments, its savings and its spending, adding up to it.
  const [commitments, savings, spending] = ready.rows.map((r) => Number(setupValue(r.value, scope)));
  assert.deepEqual(ready.rows.map((r) => r.tone), ["commit", "save", "spend"]);
  assert.equal(commitments + savings + spending, AINA_ANSWERS.salary);
  assert.equal(setupText(ready.bar!.over, scope), "Salary RM 3,300");
  assert.equal(setupText(ready.month!.say, scope), "This November has **31 days**.");
  assert.equal(setupText(ready.month!.sub, scope), "25th Oct – 24th Nov");
  // Round 95: the app draws no "÷ days" sum under the month (board v127 SCREENS.summary), but the spec keeps it: builds
  // before v127 draw it unconditionally.
  assert.equal(setupText(ready.month!.calc, scope).endsWith("to spend ÷ 31 days"), true);
});

test("a template with no engine has no money figures", () => {
  const checked = checkAnswers({ steps: setup.steps.slice(0, 1) }, { salary: 3300 });
  assert.ok(checked.ok);
  assert.equal(setupMoney({ ...EXPENSES_V2, engine: undefined }, checked, "2026-11-15"), null);
});

test("setup's words read answers, values and what the engine works out", () => {
  const scope = {
    answers: { keep: 20, commitments: [{ what: "Rent", amount: 750, day: 1 }] },
    values: { left: 1270 },
    money: { free: 1016, sourcesLine: "Salary RM 3,300" },
    now: { keepPct: 20 },
  };
  assert.equal(setupText("How much of the {values.left|rm} do you want to keep?", scope), "How much of the RM 1,270 do you want to keep?");
  assert.equal(setupText("Keep {answers.keep}%", scope), "Keep 20%");
  assert.equal(setupText("{money.sourcesLine}", scope), "Salary RM 3,300");
  assert.equal(setupText("{now.keepPct}% of what's left", scope), "20% of what's left");
  assert.equal(setupValue("$answers.commitments.sum", scope), 750);
  assert.equal(setupValue("$money.free", scope), 1016);
  assert.equal(setupValue(300, scope), 300);
  assert.equal(setupValue("$money.nothing.here", scope), undefined);
});

test("the values so far work on answers still being given", () => {
  assert.deepEqual(setupValues(setup, { salary: 3300, commitments: [{ what: "Rent", amount: 750, day: 1 }] }), { left: 2550, toSpend: 2550 });
  assert.deepEqual(setupValues(setup, { salary: 3300 }), { left: 3300, toSpend: 3300 });
});
