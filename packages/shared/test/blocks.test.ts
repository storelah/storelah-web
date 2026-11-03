import assert from "node:assert/strict";
import { test } from "node:test";

import { bindSummary, fillText, formatValue, holds, resolve, valueOf } from "../src/blocks/bind";
import { BLOCKS, CATALOGUE_VERSION } from "../src/blocks/catalogue";
import { checkBlocks, checkPage, checkTree, type BlocksContext, type CheckTable } from "../src/blocks/check";
import type { BlocksConfig } from "../src/registry/types/blocks";
import { validateComponentConfig } from "../src/registry/validate";
import { checkTemplateSpec, TEMPLATE_COMPONENT_TYPES } from "../src/templates/spec";
import { COST_PER_VISIT, DONE_THIS_WEEK, GYM_MONTH, LIFTS, TASKS, TODAY } from "./blocks-fixtures";
import { CALENDAR, DAILY_SPENDING, EXPENSES_V2, SALARY_BREAKDOWN } from "./expenses-v2";
import { wireToday } from "../src/blocks/pages";
import { today as todayValues } from "../src/money/values";
import { aina } from "../src/templates/expenses-sample";

const EXPENSES_CTX: BlocksContext = {
  tables: new Map<string, CheckTable>(EXPENSES_V2.collections.map((c) => [c.key, { fields: c.fields, write: c.write }])),
  engine: EXPENSES_V2.engine,
};
const NO_ENGINE: BlocksContext = { tables: new Map([["lifts", LIFTS], ["tasks", TASKS]]) };

const copy = <T>(v: T): T => structuredClone(v);
/** Every problem of a card: its shape (through the registry, as a read does), then what it points at. */
function problems(config: unknown, ctx: BlocksContext): string[] {
  const shape = validateComponentConfig("blocks", 1, config);
  if (!shape.ok) return shape.errors;
  return checkBlocks(config as BlocksConfig, ctx);
}

test("blocks is a template component type, and the catalogue counts every block's since", () => {
  assert.ok(TEMPLATE_COMPONENT_TYPES.includes("blocks"));
  assert.equal(CATALOGUE_VERSION, Math.max(...BLOCKS.map((b) => b.since)));
});

for (const card of [DAILY_SPENDING, CALENDAR, SALARY_BREAKDOWN]) {
  test(`Expenses' ${card.title} passes its checks`, () => {
    assert.deepEqual(problems(card.config, EXPENSES_CTX), []);
  });
}

test("the Expenses fixture gains its three cards and still passes the seed path", () => {
  const titles = EXPENSES_V2.components.filter((c) => c.type === "blocks").map((c) => c.title);
  assert.deepEqual(titles, ["Daily spending", "Calendar", "Salary breakdown"]);
  const check = checkTemplateSpec(EXPENSES_V2);
  assert.ok(check.ok, check.ok ? "" : check.errors.join("\n"));
  assert.deepEqual(check.warnings, []);
});

for (const [name, card] of Object.entries({ COST_PER_VISIT, DONE_THIS_WEEK, TODAY, GYM_MONTH })) {
  test(`the ${name} fixture passes with no engine`, () => {
    assert.deepEqual(problems(card, NO_ENGINE), []);
  });
}

// ---- the money rule ---------------------------------------------------------------------------------------------------

const daily = () => copy(DAILY_SPENDING.config) as unknown as Record<string, unknown> & { tree: { kids: Record<string, unknown>[] } };

test("a money card refuses arithmetic over a money value", () => {
  const cfg = daily();
  cfg.tree.kids[2].value = { op: "add", a: "$now.left", b: 500 };
  assert.match(problems(cfg, EXPENSES_CTX).join("\n"), /arithmetic over \$now\.left is refused/);
});

test("a money card refuses a figure written in its words", () => {
  const cfg = daily();
  cfg.tree.kids[2].caption = "You can spend 500 a day";
  assert.match(problems(cfg, EXPENSES_CTX).join("\n"), /can't hold a figure of their own/);
  const line = daily();
  ((line.tree.kids[1].kids as Record<string, unknown>[])[0].lines as { text: string }[])[0].text = "You can spend {now.free|rm} or 30 a day";
  assert.match(problems(line, EXPENSES_CTX).join("\n"), /can't hold a figure of their own/);
});

test("a money card refuses overIf false and a week's read", () => {
  const cfg = daily();
  cfg.tree.kids[2].overIf = false;
  assert.ok(problems(cfg, EXPENSES_CTX).length > 0);
  const week = copy(SALARY_BREAKDOWN.config) as unknown as { reads: Record<string, { period: unknown }> };
  week.reads.cats.period = { by: "calendar", preset: "week" };
  assert.match(problems(week, EXPENSES_CTX).join("\n"), /reads by pay month only/);
});

test("a money value needs its engine, and names a value the engine has", () => {
  assert.match(problems(DAILY_SPENDING.config, { tables: EXPENSES_CTX.tables }).join("\n"), /needs the pay_month_money engine/);
  const cfg = daily();
  cfg.summary = { figure: "$now.leftover", caption: "left today" };
  assert.match(problems(cfg, EXPENSES_CTX).join("\n"), /the engine has no value leftover/);
});

test("arithmetic over reads is fine on a card with no engine", () => {
  assert.equal(problems(COST_PER_VISIT, NO_ENGINE).length, 0);
});

// ---- the tree ---------------------------------------------------------------------------------------------------------

test("checkTree refuses unknown blocks and actions, a twice-used id, and a style key", () => {
  const unknown = daily();
  unknown.tree.kids.push({ b: "sparkle", id: "x" });
  assert.match(checkTree(unknown as unknown as BlocksConfig).join("\n"), /unknown block sparkle/);
  const action = daily();
  action.tree.kids[0].info = [{ do: "launch" }];
  assert.match(checkTree(action as unknown as BlocksConfig).join("\n"), /unknown action launch/);
  const twice = daily();
  twice.tree.kids[3].id = "left";
  assert.match(checkTree(twice as unknown as BlocksConfig).join("\n"), /id left is used twice/);
  const style = daily();
  style.tree.kids[0].color = "#ff0000";
  assert.match(checkTree(style as unknown as BlocksConfig).join("\n"), /must NOT have additional properties/);
});

test("checkTree holds the budgets: 80 blocks, 8 deep, 8 reads", () => {
  const many = { ...COST_PER_VISIT, tree: { b: "card", id: "c", kids: Array.from({ length: 4 }, (_, i) => ({ b: "stack", id: `s${i}`, kids: Array.from({ length: 24 }, (_, j) => ({ b: "text", id: `t${i}_${j}`, text: "x" })) })) } };
  assert.match(checkTree(many as unknown as BlocksConfig).join("\n"), /at most 80 blocks/);
  let deep: Record<string, unknown> = { b: "text", id: "leaf", text: "x" };
  for (let i = 0; i < 9; i++) deep = { b: "stack", id: `d${i}`, kids: [deep] };
  assert.match(checkTree({ ...COST_PER_VISIT, tree: deep } as unknown as BlocksConfig).join("\n"), /nest at most 8 deep/);
  const reads = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`r${i}`, { kind: "value", aggregate: "count" }]));
  assert.match(checkTree({ ...COST_PER_VISIT, reads } as unknown as BlocksConfig).join("\n"), /at most 8 reads/);
});

test("summary is required, and the registry refuses a card without one", () => {
  const { summary: _, ...rest } = copy(COST_PER_VISIT);
  const r = validateComponentConfig("blocks", 1, rest);
  assert.equal(r.ok, false);
});

test("toggleDone is refused on a locked table and needs a boolean doneField", () => {
  const locked: BlocksContext = { tables: new Map([["tasks", { ...TASKS, write: "locked" as const }]]) };
  assert.match(problems(TODAY, locked).join("\n"), /toggleDone can't write tasks/);
  const noDone = { ...copy(TODAY), doneField: "title" };
  assert.match(problems(noDone, NO_ENGINE).join("\n"), /must be a boolean field/);
});

test("references resolve: unknown reads, state and $item outside a list are refused", () => {
  const cfg = copy(COST_PER_VISIT) as unknown as { tree: { kids: Record<string, unknown>[] } };
  cfg.tree.kids[2].text = "{read.trips.count} trips, {state.open}, {item.date}";
  const lines = problems(cfg, NO_ENGINE).join("\n");
  assert.match(lines, /unknown read trips/);
  assert.match(lines, /unknown state open/);
  assert.match(lines, /only read under a block that draws a list/);
  const pick = copy(CALENDAR.config) as unknown as { state: Record<string, unknown> };
  pick.state.calDay = { type: "bool", default: false };
  assert.match(problems(pick, EXPENSES_CTX).join("\n"), /calDay must be a date state/);
});

test("a block's references are the kind it draws, and a summary reads $now or $read", () => {
  const swap = (card: { config: unknown }, from: string, to: string) => JSON.parse(JSON.stringify(card.config).replace(from, to));
  assert.match(problems(swap(CALENDAR, '"days":"$page.days"', '"days":"$page.spent"'), EXPENSES_CTX).join("\n"), /days: \$page\.spent is money, not a list/);
  assert.match(problems(swap(SALARY_BREAKDOWN, '"series":"$read.cats"', '"series":"$now.free"'), EXPENSES_CTX).join("\n"), /series: \$now\.free is money, not a series/);
  assert.match(problems(swap(DAILY_SPENDING, '"figure":"$now.left"', '"figure":"$state.why"'), EXPENSES_CTX).join("\n"), /summary\.figure: a summary reads \$now or \$read, not \$state\.why/);
  // A series read is a day list too, as a pager of days reads one.
  assert.deepEqual(problems(GYM_MONTH, NO_ENGINE), []);
});

test("a read's fields are checked against its table", () => {
  const cfg = copy(COST_PER_VISIT) as unknown as { reads: { visits: { groupBy: { field: string } } } };
  cfg.reads.visits.groupBy.field = "when";
  assert.match(problems(cfg, NO_ENGINE).join("\n"), /lifts has no field when/);
});

// ---- the page ---------------------------------------------------------------------------------------------------------

const blocks = (config: unknown, title = "x") => ({ type: "blocks", title, config });

test("checkPage: Expenses' cards pass, and its scroll target resolves", () => {
  assert.deepEqual(checkPage([DAILY_SPENDING, CALENDAR, SALARY_BREAKDOWN]), []);
  assert.match(checkPage([CALENDAR, SALARY_BREAKDOWN]).join("\n"), /no card has the key daily_spending/);
});

test("checkPage refuses a key used twice and a shared state with two types", () => {
  assert.match(checkPage([blocks(COST_PER_VISIT), blocks(COST_PER_VISIT)]).join("\n"), /cost_per_visit is used twice/);
  const other = copy(SALARY_BREAKDOWN.config) as unknown as { state: Record<string, unknown> };
  other.state.showIncome = { type: "date", default: null, shared: true };
  assert.match(checkPage([DAILY_SPENDING, CALENDAR, blocks(other)]).join("\n"), /shared state showIncome/);
});

// ---- bindings ---------------------------------------------------------------------------------------------------------

/** Aina's day in ringgit, as the server sends it (README: keep RM 254, spend RM 1,016, RM 33 a day, RM 806 so far). */
const AINA = {
  now: { keepAmount: 254, keepPct: 20, free: 1016, perDay: 33, spentBefore: 806, limit: 21, left: 21, over: false, firstMonth: false, hasSpentToday: false, cutDown: true, onTrack: false, pastIt: false },
};

test("Daily spending's reasoning reads her numbers", () => {
  const lines = (DAILY_SPENDING.config.tree.kids[1] as { kids: { lines: { if?: unknown; text: string }[] }[] }).kids[0].lines;
  const shown = lines.filter((l) => l.if === undefined || holds(l.if, AINA)).map((l) => fillText(l.text, AINA).map((s) => (s.bold ? `**${s.text}**` : s.text)).join(""));
  assert.deepEqual(shown, [
    "You planned to keep **RM 254** (20%) after commitments.",
    "So you can spend **RM 1,016** this month, or **RM 33** a day.",
    "You've spent **RM 806** so far.",
    "Cut down to **RM 21** a day to stay on track.",
  ]);
});

test("Calendar's summary is the pay month's Spent, not today's", () => {
  const facts = aina();
  const now = wireToday(todayValues(facts));
  assert.deepEqual(bindSummary(CALENDAR.config.summary, { now }), { figure: "RM 806", caption: "spent this pay month", over: false });
});

test("a summary shows its over caption with the figure's size", () => {
  const over = { now: { left: -24, over: true } };
  assert.deepEqual(bindSummary(DAILY_SPENDING.config.summary, over), { figure: "RM 24", caption: "over today", over: true });
  assert.deepEqual(bindSummary(DAILY_SPENDING.config.summary, AINA), { figure: "RM 21", caption: "left today", over: false });
});

test("formats, series picks and arithmetic", () => {
  assert.equal(formatValue(32.77, "rmShort"), "RM 32.77");
  assert.equal(formatValue(33, "rmShort"), "RM 33");
  assert.equal(formatValue(1016.4, "rm"), "RM 1,016");
  assert.equal(formatValue(5, "rm2"), "RM 5.00");
  assert.equal(formatValue("2026-10-25", "dayMonth"), "25 Oct");
  assert.equal(formatValue(2026), "2026");
  const scope = { read: { visits: { kind: "series", points: [], count: 30, sum: 30 } } };
  assert.equal(resolve("$read.visits.count", scope), 30);
  assert.equal(valueOf(COST_PER_VISIT.summary.figure, scope), 200 / 30);
  assert.equal(valueOf({ op: "div", a: 200, b: 0 }, scope), 0);
  assert.equal(holds({ value: "$read.visits.count", op: "gt", than: 24 }, scope), true);
});
