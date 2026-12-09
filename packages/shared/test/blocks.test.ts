import assert from "node:assert/strict";
import { test } from "node:test";

import { bindSummary, fillText, formatValue, holds, plainText, resolve, valueOf } from "../src/blocks/bind";
import { ACTIONS, BLOCKS, CATALOGUE_VERSION, ENGINE_GROUPS, ENGINE_KINDS, MAX_READ_DAYS, OPENS_SINCE, SHEETS, STEP_KIND_SINCE } from "../src/blocks/catalogue";
import { blocksFieldKeys, checkBlocks, checkPage, checkTree, minCatalogueOf, type BlocksContext, type CheckTable } from "../src/blocks/check";
import type { BlocksConfig } from "../src/registry/types/blocks";
import { validateComponentConfig } from "../src/registry/validate";
import { checkTemplateSpec, TEMPLATE_COMPONENT_TYPES } from "../src/templates/spec";
import { COST_PER_VISIT, DONE_THIS_WEEK, GYM_MONTH, LIFTS, TASKS, TODAY } from "./blocks-fixtures";
import { CALENDAR, DAILY_SPENDING, EXPENSES_V2, PAY_MONTH, SALARY_BREAKDOWN, SPENDING_BREAKDOWN, TODAY_CARD } from "./expenses-v2";
import * as R1 from "./expenses-r1";
import { MONTH_CARD, TO_DO_SPEC, WEEK_CARD } from "../src/templates/todo";
import * as TODO_R1 from "./todo-r1";
import * as R2 from "./expenses-r2";
import * as R10 from "./expenses-r10";
import * as TODO_R2 from "./todo-r2";
import * as TODO_R4 from "./todo-r4";
import { R8_COLLECTIONS } from "./todo-r8";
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

test("blocks is a template component type, and the catalogue is the highest since of every vocabulary", () => {
  assert.ok(TEMPLATE_COMPONENT_TYPES.includes("blocks"));
  const sinces = [BLOCKS, ACTIONS, SHEETS, ENGINE_KINDS, Object.values(ENGINE_GROUPS)].flatMap((list) => list.map((x) => x.since));
  assert.equal(CATALOGUE_VERSION, Math.max(...sinces, ...Object.values(STEP_KIND_SINCE), ...Object.values(OPENS_SINCE)));
  assert.equal(CATALOGUE_VERSION, 6);
});

for (const card of [PAY_MONTH, TODAY_CARD, DAILY_SPENDING, CALENDAR, SALARY_BREAKDOWN, SPENDING_BREAKDOWN]) {
  test(`Expenses' ${card.title} passes its checks`, () => {
    assert.deepEqual(problems(card.config, EXPENSES_CTX), []);
  });
}

test("revision 10's Salary breakdown, by category with Still free to spend and Savings, which apps hold until upgraded, passes its checks", () => {
  assert.deepEqual(problems(R10.SALARY_BREAKDOWN.config, EXPENSES_CTX), []);
});

for (const card of [R1.DAILY_SPENDING, R1.CALENDAR, R1.SALARY_BREAKDOWN]) {
  test(`revision 1's ${card.title}, which apps set up from it still hold, passes its checks`, () => {
    assert.deepEqual(problems(card.config, EXPENSES_CTX), []);
  });
}

for (const card of [R2.PAY_MONTH, R2.TODAY_CARD, R2.DAILY_SPENDING, R2.CALENDAR]) {
  test(`revision 2's ${card.title}, which apps set up from it hold until upgraded, passes its checks on catalogue 2`, () => {
    assert.deepEqual(problems(card.config, { ...EXPENSES_CTX, catalogue: 2 }), []);
  });
}

test("the Expenses fixture has the pay month and its four cards (no Today since revision 9, Spending breakdown first and Daily spending last since 11), and still passes the seed path", () => {
  const titles = EXPENSES_V2.components.filter((c) => c.type === "blocks").map((c) => c.title);
  assert.deepEqual(titles, ["Pay month", "Spending breakdown", "Calendar", "Salary breakdown", "Daily spending"]);
  assert.equal(EXPENSES_V2.revision, 14);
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
  const week = copy(SPENDING_BREAKDOWN.config) as unknown as { reads: Record<string, { period: unknown }> };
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
  twice.tree.kids[3].id = "rate";
  assert.match(checkTree(twice as unknown as BlocksConfig).join("\n"), /id rate is used twice/);
  const style = daily();
  style.tree.kids[0].color = "#ff0000";
  assert.match(checkTree(style as unknown as BlocksConfig).join("\n"), /must NOT have additional properties/);
});

test("checkTree holds the budgets: 80 blocks, 8 deep, 16 reads", () => {
  const many = { ...COST_PER_VISIT, tree: { b: "card", id: "c", kids: Array.from({ length: 4 }, (_, i) => ({ b: "stack", id: `s${i}`, kids: Array.from({ length: 24 }, (_, j) => ({ b: "text", id: `t${i}_${j}`, text: "x" })) })) } };
  assert.match(checkTree(many as unknown as BlocksConfig).join("\n"), /at most 80 blocks/);
  let deep: Record<string, unknown> = { b: "text", id: "leaf", text: "x" };
  for (let i = 0; i < 9; i++) deep = { b: "stack", id: `d${i}`, kids: [deep] };
  assert.match(checkTree({ ...COST_PER_VISIT, tree: deep } as unknown as BlocksConfig).join("\n"), /nest at most 8 deep/);
  const reads = Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`r${i}`, { kind: "value", aggregate: "count" }]));
  assert.match(checkTree({ ...COST_PER_VISIT, reads } as unknown as BlocksConfig).join("\n"), /at most 16 reads/);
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
  assert.match(problems(swap(SPENDING_BREAKDOWN, '"series":"$read.cats"', '"series":"$now.free"'), EXPENSES_CTX).join("\n"), /series: \$now\.free is money, not a series/);
  assert.match(problems(swap(R10.SALARY_BREAKDOWN, '"cats":"$read.cats"', '"cats":"$now.free"'), EXPENSES_CTX).join("\n"), /cats: \$now\.free is money, not a series/);
  assert.match(problems(swap(DAILY_SPENDING, '"figure":"$now.limit"', '"figure":"$state.why"'), EXPENSES_CTX).join("\n"), /summary\.figure: a summary reads \$now or \$read, not \$state\.why/);
  // A series read is a day list too, as a pager of days reads one.
  assert.deepEqual(problems(GYM_MONTH, NO_ENGINE), []);
});

test("a read's fields are checked against its table", () => {
  const cfg = copy(COST_PER_VISIT) as unknown as { reads: { visits: { groupBy: { field: string } } } };
  cfg.reads.visits.groupBy.field = "when";
  assert.match(problems(cfg, NO_ENGINE).join("\n"), /lifts has no field when/);
});

// ---- catalogue 2: the pay month's sheet and tiles, a day's entries, openRow --------------------------------------------

type Tree = Record<string, unknown> & { kids: Tree[] };
type Editable = Record<string, unknown> & { state: Record<string, unknown>; reads: Record<string, Record<string, unknown>>; tree: Tree };
const edit = (card: { config: unknown }) => copy(card.config) as Editable;
/** The pay month's sheet, its key rows and its tiles; the calendar's day cards; Daily spending's chart. */
const sheetOf = (cfg: Editable) => cfg.tree.kids[0].kids[1];
const rowsOf = (cfg: Editable) => sheetOf(cfg).kids[0].rows as Record<string, unknown>[];
const tilesOf = (cfg: Editable) => sheetOf(cfg).kids[1].tiles as Record<string, unknown>[];
const dayCardsOf = (cfg: Editable) => cfg.tree.kids[0].kids[0].kids[4];
const spentRowsOf = (cfg: Editable) => dayCardsOf(cfg).spentRows as Record<string, unknown>;

test("the new blocks' schemas are closed: a style key is refused on a sheet, a tile, spent rows and a legend", () => {
  const sheet = edit(DAILY_SPENDING);
  sheet.tree.kids[1].color = "#ff0000";
  const tile = edit(PAY_MONTH);
  tilesOf(tile)[0].color = "#ff0000";
  const spent = edit(CALENDAR);
  spentRowsOf(spent).color = "#ff0000";
  const legend = edit(DAILY_SPENDING);
  (legend.tree.kids[3].kids[0].key as Record<string, unknown>).color = "#ff0000";
  for (const cfg of [sheet, tile, spent, legend]) assert.match(checkTree(cfg as unknown as BlocksConfig).join("\n"), /must NOT have additional properties/);
});

test("a sheet opens on a bool state, and an eye needs the state it flips", () => {
  const cfg = edit(PAY_MONTH);
  cfg.state.info = { type: "date", default: null };
  assert.match(problems(cfg, EXPENSES_CTX).join("\n"), /\.state: info must be a bool state/);
  const eye = edit(PAY_MONTH);
  delete rowsOf(eye)[0].hiddenUnless;
  assert.match(problems(eye, EXPENSES_CTX).join("\n"), /rows\[0\]: the eye needs hiddenUnless/);
});

test("the money rule holds over tiles: no arithmetic, no figure in their words, conditions walked", () => {
  const calc = edit(PAY_MONTH);
  tilesOf(calc)[2].value = { op: "div", a: "$page.spent", b: "$page.length" };
  assert.match(problems(calc, EXPENSES_CTX).join("\n"), /arithmetic over \$page\.spent is refused/);
  const words = edit(PAY_MONTH);
  tilesOf(words)[0].caption = "Spread over 31 days";
  assert.match(problems(words, EXPENSES_CTX).join("\n"), /can't hold a figure of their own \("Spread over 31 days"\)/);
  // The Heatmap key's words are a list, and are words too (expenses.ts payCalendar heat.words).
  const heat = JSON.parse(JSON.stringify(CALENDAR.config).replace('"Under half"', '"Under RM 16"'));
  assert.match(problems(heat, EXPENSES_CTX).join("\n"), /heat\.words\[0\]: a money card's words can't hold a figure of their own \("Under RM 16"\)/);
  const cond = edit(PAY_MONTH);
  tilesOf(cond)[1].overIf = { not: 7 };
  assert.match(problems(cond, EXPENSES_CTX).join("\n"), /tiles\[1\]\.overIf\.not/);
});

test("a days read covers a bounded period, and a day's spent rows read one, with fields of its table", () => {
  for (const period of [undefined, { by: "payMonth", offset: "page", upTo: true }, { by: "calendar", preset: "year" }]) {
    const cfg = edit(CALENDAR);
    cfg.reads.bought.period = period;
    assert.match(problems(cfg, EXPENSES_CTX).join("\n"), new RegExp(`reads\\.bought: a days read covers .* at most ${MAX_READ_DAYS} days`), JSON.stringify(period));
  }
  const kind = edit(CALENDAR);
  spentRowsOf(kind).rows = "$page.days";
  assert.match(problems(kind, EXPENSES_CTX).join("\n"), /spentRows\.rows: \$page\.days is a list, not entries by day/);
  const field = edit(CALENDAR);
  spentRowsOf(field).subField = "what";
  assert.match(problems(field, EXPENSES_CTX).join("\n"), /spentRows\.subField: expenses has no field what/);
  const sorted = edit(SPENDING_BREAKDOWN);
  sorted.reads.cats.sort = { field: "amount", direction: "desc" };
  assert.match(problems(sorted, EXPENSES_CTX).join("\n"), /sort is only for rows and days reads/);
});

test("openRow opens an entry of a day's spent rows, from catalogue 2", () => {
  const date = edit(CALENDAR);
  spentRowsOf(date).tap = [{ do: "openRow", row: "$item.date" }];
  assert.match(problems(date, EXPENSES_CTX).join("\n"), /openRow opens an entry a list draws, \$item\.id/);
  const outside = edit(DAILY_SPENDING);
  outside.tree.kids[0].info = [{ do: "openRow", row: "$item.id" }];
  const outsideProblems = problems(outside, EXPENSES_CTX).join("\n");
  assert.match(outsideProblems, /\$item\.id is only read under a block that draws a list/);
  assert.match(outsideProblems, /info\[0\]: openRow opens an entry a list draws/);
  const old = checkBlocks(CALENDAR.config as unknown as BlocksConfig, { ...EXPENSES_CTX, catalogue: 1 }).join("\n");
  assert.match(old, /spentRows\.tap\[0\]: openRow needs catalogue 2/);
  assert.match(checkBlocks(DAILY_SPENDING.config as unknown as BlocksConfig, { ...EXPENSES_CTX, catalogue: 1 }).join("\n"), /sheet needs catalogue 2/);
});

test("Expenses needs catalogue 6, revision 2's cards catalogue 2, and revision 1's catalogue 1", () => {
  // Salary breakdown draws the `breakdown` block (catalogue 6, revision 10 on); a build on 5 draws its fallback.
  assert.equal(minCatalogueOf(EXPENSES_V2), 6);
  assert.match(checkBlocks(SALARY_BREAKDOWN.config as unknown as BlocksConfig, { ...EXPENSES_CTX, catalogue: 5 }).join("\n"), /breakdown needs catalogue 6/);
  // Its setup asks the savings in RM (the save step, catalogue 6), so the older cards on their own come with a setup
  // that has no such step.
  const older = { ...EXPENSES_V2, setup: { ...EXPENSES_V2.setup!, steps: EXPENSES_V2.setup!.steps.filter((s) => s.kind !== "save") } };
  assert.equal(minCatalogueOf({ ...older, components: [R2.PAY_MONTH, R2.TODAY_CARD, R2.DAILY_SPENDING, R2.CALENDAR, R1.SALARY_BREAKDOWN] }), 2);
  // A build on catalogue 4 is told which: the pay month's sentence. Its fallback, revision 2's header, is one it draws.
  assert.match(checkBlocks(PAY_MONTH.config as unknown as BlocksConfig, { ...EXPENSES_CTX, catalogue: 4 }).join("\n"), /sentence needs catalogue 5/);
  assert.equal(minCatalogueOf({ ...older, components: [R1.DAILY_SPENDING, R1.CALENDAR, R1.SALARY_BREAKDOWN] }), 1);
});

test("a day's spent rows are fields of the card's own table, so a column removal sees them", () => {
  assert.deepEqual(blocksFieldKeys(CALENDAR.config as unknown as BlocksConfig).sort(), ["amount", "category", "date", "item"]);
});

// ---- catalogue 3: To-do's week and month, each list by day -------------------------------------------------------------

const TO_DO_CTX: BlocksContext = { tables: new Map<string, CheckTable>(TO_DO_SPEC.collections.map((c) => [c.key, { fields: c.fields, write: c.write }])) };
/** The tables an app made before revision 9 holds: Work's type kept (the upgrade never removes a field), which its older cards name. */
const TO_DO_R8_CTX: BlocksContext = { tables: new Map<string, CheckTable>(R8_COLLECTIONS.map((c) => [c.key, { fields: c.fields, write: c.write }])) };
/**
 * A To-do card's pager, after its title (revision 10): the week's in its "Schedule" card under the summary, the month's
 * in its card under "Calendar".
 */
const pagerOf = (cfg: Editable): Tree => (cfg.tree.b === "stack" ? cfg.tree.kids[1].kids[1] : cfg.tree.kids[1]);
/** The week's header, tiles and day list, the month card's header, grid and its lists' cards. */
const weekKids = (cfg: Editable) => pagerOf(cfg).kids[0].kids;
/** The week's summary over its card. */
const summaryOf = (cfg: Editable) => cfg.tree.kids[0];

for (const card of [WEEK_CARD, MONTH_CARD]) {
  test(`To-do's ${card.title} passes its checks`, () => {
    assert.deepEqual(problems(card.config, TO_DO_CTX), []);
  });
}

for (const card of [TODO_R1.WEEK_CARD, TODO_R1.MONTH_CARD]) {
  test(`revision 1's To-do ${card.title}, which apps adopted from it hold until upgraded, passes its checks on catalogue 3`, () => {
    assert.deepEqual(problems(card.config, { ...TO_DO_R8_CTX, catalogue: 3 }), []);
  });
}

test("revision 2's To-do Week, which apps adopted from it hold until upgraded, passes its checks on catalogue 4", () => {
  assert.deepEqual(problems(TODO_R2.WEEK_CARD.config, { ...TO_DO_R8_CTX, catalogue: 4 }), []);
});

test("revision 4's To-do Week, its card and dots, which apps hold until upgraded, passes its checks on catalogue 5", () => {
  assert.deepEqual(problems(TODO_R4.WEEK_CARD.config, { ...TO_DO_R8_CTX, catalogue: 5 }), []);
});

test("To-do needs catalogue 5 for its summary, and a build on 4, 3 or 2 is told so block by block", () => {
  assert.equal(minCatalogueOf(TO_DO_SPEC), 5);
  assert.match(checkBlocks(WEEK_CARD.config as unknown as BlocksConfig, { ...TO_DO_CTX, catalogue: 4 }).join("\n"), /dueSentence needs catalogue 5/);
  assert.deepEqual(checkBlocks(MONTH_CARD.config as unknown as BlocksConfig, { ...TO_DO_CTX, catalogue: 3 }), []);
  const old = checkBlocks(WEEK_CARD.config as unknown as BlocksConfig, { ...TO_DO_CTX, catalogue: 2 }).join("\n");
  assert.match(old, /weekTiles needs catalogue 3/);
  assert.match(old, /dayList needs catalogue 3/);
  assert.match(checkBlocks(MONTH_CARD.config as unknown as BlocksConfig, { ...TO_DO_CTX, catalogue: 2 }).join("\n"), /monthGrid needs catalogue 3/);
});

test("a list's days are a days read, its rows fields of that read's table, and its schema closed", () => {
  const kind = edit(WEEK_CARD);
  (weekKids(kind)[1].lists as Record<string, unknown>[])[0].days = "$read.workLeft";
  assert.match(problems(kind, TO_DO_CTX).join("\n"), /lists\[0\]\.days: \$read\.workLeft is a value, not entries by day/);
  const sub = edit(WEEK_CARD);
  (weekKids(sub)[2].lists as Record<string, unknown>[])[1].subField = "type";
  assert.match(problems(sub, TO_DO_CTX).join("\n"), /lists\[1\]\.subField: personal has no field type/);
  const time = edit(MONTH_CARD);
  weekKids(time)[2].timeField = "when";
  const lines = problems(time, TO_DO_CTX).join("\n");
  assert.match(lines, /timeField: work has no field when/);
  assert.match(lines, /timeField: personal has no field when/);
  const styled = edit(WEEK_CARD);
  (weekKids(styled)[1].lists as Record<string, unknown>[])[0].color = "#ff0000";
  assert.match(checkTree(styled as unknown as BlocksConfig).join("\n"), /must NOT have additional properties/);
});

test("a day's to-dos open in their drawer and tick off in either list, never on a table only an engine writes", () => {
  // openRow is an entry's here, as it is under a day's spent rows; tick toggles both lists' rows.
  assert.deepEqual(problems(WEEK_CARD.config, TO_DO_CTX), []);
  const locked: BlocksContext = { tables: new Map([...TO_DO_CTX.tables].map(([k, t]) => [k, k === "personal" ? { ...t, write: "locked" as const } : t])) };
  assert.match(problems(WEEK_CARD.config, locked).join("\n"), /tick\[0\]: toggleDone can't write personal, which only its engine writes/);
  const notDone = { tables: new Map([...TO_DO_CTX.tables].map(([k, t]) => [k, k === "personal" ? { ...t, fields: t.fields.filter((f) => f.key !== "done") } : t])) };
  assert.match(problems(WEEK_CARD.config, notDone).join("\n"), /doneField: done must be a boolean field of personal/);
  // A row opens its entry, not its day.
  const day = edit(WEEK_CARD);
  weekKids(day)[2].tap = [{ do: "openRow", row: "$item.date" }];
  assert.match(problems(day, TO_DO_CTX).join("\n"), /kids\[2\]\.tap\[0\]: openRow opens an entry a list draws, \$item\.id/);
});

test("a week or a month page says itself in words, and a pay month's page holds no such words", () => {
  const head = (cfg: Editable) => weekKids(cfg)[0];
  // Revision 8: the week's name alone ("This week", "16 – 22 Nov") on the title row.
  assert.deepEqual([head(edit(WEEK_CARD)).text, head(edit(WEEK_CARD)).size, head(edit(WEEK_CARD)).today], ["{page.range}", "title", "Today"]);
  const payMonth = edit(R1.CALENDAR);
  payMonth.tree.kids[0].text = "{page.range}";
  assert.match(problems(payMonth, EXPENSES_CTX).join("\n"), /\$page\.range: a page has no range/);
  // A week's state picks a date and opens the day: the tiles' pick is a date, their show a yes or no.
  const show = edit(WEEK_CARD);
  show.state.dayOpen = { type: "date", default: null };
  assert.match(problems(show, TO_DO_CTX).join("\n"), /\.show: dayOpen must be a bool state/);
});

test("the week reads its own table's fields for a column removal, and each list's undated to-dos never", () => {
  // Revision 9: a day's rows badge their priority ("High"), so a column removal sees it; Work's type is gone.
  assert.deepEqual(blocksFieldKeys(WEEK_CARD.config as unknown as BlocksConfig).sort(), ["date", "done", "priority", "time", "what"]);
  const reads = (WEEK_CARD.config.reads as Record<string, { filters?: unknown[] }>);
  for (const read of Object.values(reads)) assert.deepEqual(read.filters?.[0], { field: "date", op: "not_empty" });
});

test("the week steps by its ‹ › alone, still gliding, so a swipe on it moves Home; the month still swipes", () => {
  // poc.html v58: a sideways swipe on the week belongs to Home's pager, which moves to the next app.
  const pager = (card: { config: unknown }) => pagerOf(edit(card));
  assert.deepEqual([pager(WEEK_CARD).b, pager(WEEK_CARD).swipe, pager(WEEK_CARD).glide], ["pager", false, true]);
  assert.equal(weekKids(edit(WEEK_CARD))[0].arrows, true);
  assert.deepEqual([pager(MONTH_CARD).b, pager(MONTH_CARD).swipe, pager(MONTH_CARD).glide], ["pager", undefined, undefined]);
  // Glide is a yes or no.
  const odd = edit(WEEK_CARD);
  pagerOf(odd).glide = "smooth";
  assert.match(checkTree(odd as unknown as BlocksConfig).join("\n"), /glide/);
});

test("the summary and the week's fold show sets of rows reads, one text state picking the set shown", () => {
  // poc.html v68 tdSummary, tdSetList: overdue and upcoming, each across both lists, the one shown kept in `set`.
  const week = edit(WEEK_CARD);
  assert.equal(summaryOf(week).b, "dueSentence");
  assert.equal(summaryOf(week).optional, true);
  assert.deepEqual(week.state.set, { type: "text", default: null });
  assert.deepEqual(week.state.dayOpen, { type: "bool", default: false });
  assert.deepEqual([weekKids(week)[1].set, weekKids(week)[2].set], ["set", "set"]);
  const sets = summaryOf(week).sets as { key: string; lists: { rows: string }[] }[];
  assert.deepEqual(sets.map((x) => x.key), ["overdue", "today", "tomorrow", "week"]);
  assert.deepEqual(weekKids(week)[2].sets, summaryOf(week).sets);
  // What's ahead is counted by value reads, never by rows.
  const ahead = edit(WEEK_CARD);
  (summaryOf(ahead).ahead as string[])[0] = "$read.todayWork";
  assert.match(problems(ahead, TO_DO_CTX).join("\n"), /ahead\[0\]: \$read\.todayWork is rows, not a value/);
  // A set's list is a rows read, and its rows show fields of that read's table.
  const days = edit(WEEK_CARD);
  (summaryOf(days).sets as { lists: Record<string, unknown>[] }[])[0].lists[0].rows = "$read.work";
  assert.match(problems(days, TO_DO_CTX).join("\n"), /sets\[0\]\.lists\[0\]\.rows: \$read\.work is entries by day, not rows/);
  const sub = edit(WEEK_CARD);
  (weekKids(sub)[2].sets as { lists: Record<string, unknown>[] }[])[1].lists[1].subField = "type";
  assert.match(problems(sub, TO_DO_CTX).join("\n"), /lists\[1\]\.subField: personal has no field type/);
  // The set shown is a text state.
  const bool = edit(WEEK_CARD);
  bool.state.set = { type: "bool", default: false };
  assert.match(problems(bool, TO_DO_CTX).join("\n"), /\.set: set must be a text state \(it is bool\)/);
  // Its rows tick off in either list, as a day's do.
  const locked: BlocksContext = { tables: new Map([...TO_DO_CTX.tables].map(([k, t]) => [k, k === "personal" ? { ...t, write: "locked" as const } : t])) };
  assert.match(problems(WEEK_CARD.config, locked).join("\n"), /tick\[0\]: toggleDone can't write personal/);
});

test("the sets read what's overdue, today's, tomorrow's and the rest of this week's, and what's ahead counts from today", () => {
  const reads = edit(WEEK_CARD).reads;
  assert.equal(Object.keys(reads).length, 14);
  assert.deepEqual(reads.overWork.period, { by: "calendar", preset: "today", offset: -1, upTo: true });
  assert.deepEqual(reads.todayWork.period, { by: "calendar", preset: "today" });
  assert.deepEqual(reads.tomorrowPersonal.period, { by: "calendar", preset: "today", offset: 1 });
  assert.deepEqual(reads.weekWork.period, { by: "calendar", preset: "week", fromToday: 2 });
  assert.deepEqual(reads.aheadWork.period, { by: "calendar", preset: "today", onward: true });
  assert.deepEqual([reads.overWork.kind, reads.weekPersonal.kind, reads.weekPersonal.limit, reads.aheadPersonal.kind], ["rows", "rows", 24, "value"]);
  // fromToday counts from today, so never by the page.
  const paged = edit(WEEK_CARD);
  paged.reads.weekWork.period = { by: "calendar", preset: "week", offset: "page", fromToday: 2 };
  assert.match(problems(paged, TO_DO_CTX).join("\n"), /reads\.weekWork\.period: fromToday counts from today/);
  // A days read is bounded: onward has no end. Nor do onward and upTo go together.
  const unbounded = edit(WEEK_CARD);
  unbounded.reads.work.period = { by: "calendar", preset: "week", onward: true };
  assert.match(problems(unbounded, TO_DO_CTX).join("\n"), /reads\.work: a days read covers a pay month, a month, a week or a day/);
  const both = edit(WEEK_CARD);
  both.reads.aheadWork.period = { by: "calendar", preset: "today", onward: true, upTo: true };
  assert.match(problems(both, TO_DO_CTX).join("\n"), /onward goes with neither upTo nor toDate/);
  // A set sorts by day, then time (tdByWhen), and Home's batch reads it too, for its summary.
  assert.deepEqual([reads.todayWork.sort, reads.overPersonal.home], [{ field: "date", direction: "asc", then: "time" }, undefined]);
  const then = edit(WEEK_CARD);
  (then.reads.todayPersonal.sort as Record<string, unknown>).then = "type";
  assert.match(problems(then, TO_DO_CTX).join("\n"), /reads\.todayPersonal\.sort\.then: personal has no field type/);
});

test("revision 10's week: in a card titled Schedule under the summary, a back-to-today icon, no dots, and its checklist grouped by a bool state", () => {
  // poc.html v70 tdWeekCard, tdWeekTitle, tdDayList, tdTree (the founder, 15 and 16 Nov); board round 78's "Schedule".
  const week = edit(WEEK_CARD);
  assert.deepEqual([week.tree.b, week.tree.kids.map((k) => k.b)], ["stack", ["dueSentence", "card"]]);
  assert.deepEqual([week.tree.kids[1].kids.map((k) => k.b), week.tree.kids[1].kids[0].text], [["title", "pager"], "Schedule"]);
  const [head, tiles, day] = weekKids(week);
  assert.deepEqual([head.today, head.home, tiles.dots, day.group], ["Today", { pick: "day", set: "set" }, undefined, { state: "group", label: "Group by list", other: "Other" }]);
  // The icon's states are the day picked (a date) and the set shown (text).
  const homeless = edit(WEEK_CARD);
  (weekKids(homeless)[0].home as Record<string, unknown>).pick = "set";
  assert.match(problems(homeless, TO_DO_CTX).join("\n"), /home\.pick: set must be a date state/);
  assert.deepEqual(week.state.group, { type: "bool", default: false });
  assert.deepEqual(problems(week, TO_DO_CTX), []);
  // The grouping is a yes or no, its words closed.
  const odd = edit(WEEK_CARD);
  odd.state.group = { type: "date", default: null };
  assert.match(problems(odd, TO_DO_CTX).join("\n"), /group\.state: group must be a bool state \(it is date\)/);
  const styled = edit(WEEK_CARD);
  (weekKids(styled)[2].group as Record<string, unknown>).color = "#ff0000";
  assert.match(checkTree(styled as unknown as BlocksConfig).join("\n"), /must NOT have additional properties/);
});

test("the calendar's day lists its commitments as one card over their total, as its spending", () => {
  // poc.html v70 commitCard: "Total commitments", as spending ends "Total spent".
  const day = (CALENDAR.config.tree as unknown as Tree).kids[0].kids[0].kids.find((k) => k.b === "dayCards")!;
  assert.deepEqual([day.total, day.commitTotal], ["Total spent", "Total commitments"]);
  assert.deepEqual(problems(CALENDAR.config, EXPENSES_CTX), []);
});

test("revision 8's month: its name on one row with ‹ ›, shaded by what's left, the day picked in a sheet", () => {
  const month = edit(MONTH_CARD);
  // Revision 10: "Calendar" over it, the page's title not paging.
  assert.deepEqual([month.tree.kids[0].b, month.tree.kids[0].text], ["title", "Calendar"]);
  const [head, grid, day] = weekKids(month);
  assert.deepEqual([head.size, head.text, head.year, head.key, head.pick], ["title", "{page.name}", true, undefined, undefined]);
  assert.deepEqual(grid.shade, { label: "To-dos", steps: ["1", "2", "3", "4", "5+"] });
  // An older build draws the lists' key under the grid and a card per list: both stay, with no ordinal in the head.
  assert.equal(grid.key, true);
  assert.equal(day.in, "sheet");
  assert.doesNotMatch(String(day.head), /ordinal/);
  assert.deepEqual(problems(MONTH_CARD.config, TO_DO_CTX), []);
  const odd = edit(MONTH_CARD);
  weekKids(odd)[1].pick = "mo";
  assert.match(problems(odd, TO_DO_CTX).join("\n"), /\.pick: mo must be a date state \(it is period\)/);
  const loud = edit(MONTH_CARD);
  (weekKids(loud)[1].shade as Record<string, unknown>).color = "#ff0000";
  assert.match(checkTree(loud as unknown as BlocksConfig).join("\n"), /must NOT have additional properties/);
});

test("revision 10's calendar: titled with its info opening the pay month sheet, Heatmap | Activity on a text state, the day in a sheet", () => {
  const kids = (CALENDAR.config.tree as unknown as Tree).kids[0].kids[0].kids;
  const head = kids.find((k) => k.b === "monthHeader")!;
  const grid = kids.find((k) => k.b === "payCalendar")!;
  const day = kids.find((k) => k.b === "dayCards")!;
  assert.deepEqual([head.size, head.text, head.year, head.title, head.info], ["title", "{page.from|dayMonth} – {page.to|dayMonth}", true, "Calendar", [{ do: "set", state: "info", to: true }]]);
  // The sheet it opens is the pay month's: its state is shared, a bool on both cards.
  assert.deepEqual([(CALENDAR.config.state as Record<string, unknown>).info, (PAY_MONTH.config.state as Record<string, unknown>).info], [{ type: "bool", default: false, shared: true }, { type: "bool", default: false, shared: true }]);
  assert.deepEqual(head.views, { state: "calView", options: [{ key: "heat", label: "Heatmap" }, { key: "act", label: "Activity" }] });
  assert.deepEqual([grid.weekdays, grid.view], ["plain", "calView"]);
  // The key in percentages of the steps (round 78), worked out on the phone; an older build draws `words`.
  assert.deepEqual(grid.heat, { per: "$page.perDay", steps: [0.5, 1], label: "Spent of daily plan:", words: ["Under half", "Half to full", "Over plan"], percent: true });
  assert.deepEqual([day.in, day.head, day.salaryTotal, day.moneyTotal, day.nothing, day.add], ["sheet", undefined, "Total salary", "Total money in", "No commitments", "Add a spend"]);
  assert.deepEqual((CALENDAR.config.state as Record<string, unknown>).calView, { type: "text", default: "heat" });
  // The switch's state must be text.
  const odd = edit(CALENDAR);
  (odd.state as Record<string, unknown>).calView = { type: "bool", default: false };
  assert.match(problems(odd, EXPENSES_CTX).join("\n"), /calView must be a text state/);
});

// ---- the page ---------------------------------------------------------------------------------------------------------

const blocks = (config: unknown, title = "x") => ({ type: "blocks", title, config });

test("checkPage: Expenses' cards pass, and revision 1's scroll target resolves", () => {
  assert.deepEqual(checkPage(EXPENSES_V2.components), []);
  assert.deepEqual(checkPage([R1.DAILY_SPENDING, R1.CALENDAR, R1.SALARY_BREAKDOWN]), []);
  assert.match(checkPage([R1.CALENDAR, R1.SALARY_BREAKDOWN]).join("\n"), /no card has the key daily_spending/);
});

test("checkPage refuses a key used twice and a shared state with two types", () => {
  assert.match(checkPage([blocks(COST_PER_VISIT), blocks(COST_PER_VISIT)]).join("\n"), /cost_per_visit is used twice/);
  const other = copy(SALARY_BREAKDOWN.config) as unknown as { state: Record<string, unknown> };
  other.state.showIncome = { type: "date", default: null, shared: true };
  assert.match(checkPage([DAILY_SPENDING, CALENDAR, blocks(other)]).join("\n"), /shared state showIncome/);
});

// ---- bindings ---------------------------------------------------------------------------------------------------------

/**
 * Aina's day in ringgit, as the server sends it (README: keep RM 254, spend RM 1,016, RM 33 a day; the board's 15 Nov:
 * RM 796.50 before today and RM 9.50 today).
 */
const AINA = {
  now: { keepAmount: 254, keepPct: 20, afterCommitments: 1270, free: 1016, perDay: 33, spentBefore: 796.5, limit: 21.95, left: 12.45, over: false, overBy: 0, spentToday: 9.5, firstMonth: false, hasSpentToday: true, cutDown: true, onTrack: false, pastIt: false },
};

/** The lines a `lines` block shows in a scope, bold runs in `**`. */
const linesShown = (lines: { if?: unknown; text: string }[], scope: Parameters<typeof holds>[1]) =>
  lines.filter((l) => l.if === undefined || holds(l.if, scope)).map((l) => fillText(l.text, scope).map((s) => (s.bold ? `**${s.text}**` : s.text)).join(""));

test("Daily spending's reasoning reads her numbers in two sentences", () => {
  const node = (DAILY_SPENDING.config.tree.kids[1] as { kids: { lines: { if?: unknown; text: string }[]; style?: string }[] }).kids[0];
  assert.equal(node.style, "sentence");
  // The board's "Why RM 22 a day" sheet, word for word.
  assert.deepEqual(linesShown(node.lines, AINA), [
    "Your balance after commitments is **RM 1,270** and you save **RM 254** of it, so you can spend **RM 1,016** this month, or **RM 33** a day.",
    "You've spent **RM 796.50** before today, so cut down to **RM 22** a day to stay on track, and today's **RM 9.50** leaves **RM 12.45**.",
  ]);
  const soFar = { now: { ...AINA.now, hasSpentToday: false, spentToday: 0, spentBefore: 806, limit: 21, left: 21 } };
  assert.deepEqual(linesShown(node.lines, soFar)[1], "You've spent **RM 806** so far, so cut down to **RM 21** a day to stay on track.");
  const past = { now: { ...AINA.now, limit: 0, cutDown: false, pastIt: true, hasSpentToday: true, spentToday: 45, over: true, overBy: 45 } };
  assert.deepEqual(linesShown(node.lines, past)[1], "You've spent **RM 796.50** before today, past it, so nothing is left until payday, and today's **RM 45** puts you **RM 45** over.");
  // A first month says the first sentence alone, with today's after it.
  const first = { now: { ...AINA.now, firstMonth: true, hasSpentToday: true, spentToday: 5, left: 28 } };
  assert.deepEqual(linesShown(node.lines, first), [
    "Your balance after commitments is **RM 1,270** and you save **RM 254** of it, so you can spend **RM 1,016** this month, or **RM 33** a day.",
    "Today's **RM 5** leaves **RM 28**.",
  ]);
});

test("the pay month says itself in one sentence, and this cycle whether it's on track", () => {
  const parts = (PAY_MONTH.config.tree.kids[0].kids[0] as unknown as { parts: { if?: unknown; text: string; chip?: string; stop?: string; line?: boolean }[] }).parts;
  const say = (scope: Parameters<typeof holds>[1]) =>
    parts.filter((p) => p.if === undefined || holds(p.if, scope)).map((p) => `${p.line ? "/ " : ""}${p.chip ? `[${plainText(p.text, scope)}]` : plainText(p.text, scope)}${p.stop ?? ""}`);
  const page = { key: 4, name: "November", from: "2026-10-25", to: "2026-11-24", spent: 806 };
  assert.deepEqual(say({ now: { key: 4, onTrack: false, overPlan: 108 }, page }), ["This pay month", "[25 Oct – 24 Nov]", "you've spent", "[RM 806]", "/ RM 108 over plan so far"]);
  assert.deepEqual(say({ now: { key: 4, onTrack: true, overPlan: 0 }, page }), ["This pay month", "[25 Oct – 24 Nov]", "you've spent", "[RM 806]", "/ You're on track"]);
  // Round 93: named by the month it ends in, once the page says it (a page read before says it plainly, as above).
  assert.deepEqual(say({ now: { key: 4, onTrack: true, overPlan: 0 }, page: { ...page, short: "Nov" } }), ["This Nov pay month", "[25 Oct – 24 Nov]", "you've spent", "[RM 806]", "/ You're on track"]);
  const october = { key: 3, name: "October", from: "2026-09-25", to: "2026-10-24", spent: 1150 };
  assert.deepEqual(say({ now: { key: 4, onTrack: false }, page: october }), ["October's pay month", "[25 Sep – 24 Oct]", "you spent", "[RM 1,150]"]);
  const december = { key: 5, name: "December", from: "2026-11-25", to: "2026-12-24", spent: 0 };
  assert.deepEqual(say({ now: { key: 4, onTrack: false }, page: december }), ["December's pay month is", "[25 Nov – 24 Dec]"]);
  // Every amount in the app's currency (round 64).
  assert.deepEqual(say({ now: { key: 4, onTrack: true, overPlan: 0 }, page, currency: "SGD" }).slice(3, 4), ["[S$806]"]);
});

test("Calendar's summary is the pay month's Spent, not today's", () => {
  const facts = aina();
  const now = wireToday(todayValues(facts));
  assert.deepEqual(bindSummary(CALENDAR.config.summary, { now }), { figure: "RM 806", caption: "spent this pay month", over: false });
});

test("a summary shows its over caption with the figure's size", () => {
  const over = { now: { left: -24, over: true } };
  assert.deepEqual(bindSummary(TODAY_CARD.config.summary, over), { figure: "RM 24", caption: "over today", over: true });
  assert.deepEqual(bindSummary(TODAY_CARD.config.summary, AINA), { figure: "RM 12.45", caption: "left today", over: false });
});

test("the web's summaries: days to payday, today's limit a day, red once nothing is left", () => {
  const now = wireToday(todayValues(aina()));
  assert.deepEqual(bindSummary(PAY_MONTH.config.summary, { now }), { figure: "10 days", caption: "to payday", over: false });
  assert.deepEqual(bindSummary(PAY_MONTH.config.summary, { now: { daysLeft: 1 } }), { figure: "1 day", caption: "to payday", over: false });
  // The board's Daily spending: "RM 22 a day" (RM 21.95).
  assert.deepEqual(bindSummary(DAILY_SPENDING.config.summary, { now }), { figure: "RM 22", caption: "a day", over: false });
  assert.deepEqual(bindSummary(DAILY_SPENDING.config.summary, { now: { limit: 0, pastIt: true } }), { figure: "RM 0", caption: "a day", over: true });
});

test("formats, series picks and arithmetic", () => {
  assert.equal(formatValue(32.77, "rmShort"), "RM 32.77");
  assert.equal(formatValue(33, "rmShort"), "RM 33");
  assert.equal(formatValue(1016.4, "rm"), "RM 1,016");
  assert.equal(formatValue(5, "rm2"), "RM 5.00");
  assert.equal(formatValue("2026-10-25", "dayMonth"), "25 Oct");
  assert.equal(formatValue("2026-11-15", "ordinalMonth"), "15th November");
  assert.equal(formatValue("2026-12-01", "ordinalMonth"), "1st December");
  assert.equal(formatValue("2026-10-25", "ordinalShort"), "25th Oct");
  assert.equal(formatValue(10, "days"), "10 days");
  assert.equal(formatValue(1, "days"), "1 day");
  assert.equal(formatValue(2026), "2026");
  const scope = { read: { visits: { kind: "series", points: [], count: 30, sum: 30 } } };
  assert.equal(resolve("$read.visits.count", scope), 30);
  assert.equal(valueOf(COST_PER_VISIT.summary.figure, scope), 200 / 30);
  assert.equal(valueOf({ op: "div", a: 200, b: 0 }, scope), 0);
  assert.equal(holds({ value: "$read.visits.count", op: "gt", than: 24 }, scope), true);
});
