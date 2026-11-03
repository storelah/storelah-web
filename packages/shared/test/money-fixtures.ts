// Aina's sample, as poc.html seeds it, on the prototype's clock: Sunday 15 November 2026. Amounts are in sen.
import type { EngineState, Payday } from "../src/money/calendar";
import assert from "node:assert/strict";

import {
  applyCommand,
  applyEffects,
  type Actor,
  type CommandFacts,
  type MoneyCommand,
  type MoneyEffects,
  type Posting,
} from "../src/money/commands";
import { amountOn, landsOn, nextDue, type RepeatSource } from "../src/money/schedule";
import type { MoneyFacts, MoneyRow } from "../src/money/values";
import { addDays, dayIn, daysBetween } from "../src/money/ymd";

export const rm = (ringgit: number) => Math.round(ringgit * 100);

export const TODAY = "2026-11-15";

/** Spending this pay month, by its day: 0 is payday, 25 October. poc.html's SEED, without its categories and times. */
const THIS_MONTH: [number, number][] = [
  [0, 14],
  [0, 28],
  [1, 30],
  [1, 7.5],
  [1, 3.5],
  [2, 9],
  [2, 19],
  [3, 14],
  [3, 21],
  [4, 14],
  [4, 8],
  [5, 6],
  [5, 31],
  [6, 11],
  [6, 20],
  [7, 31],
  [7, 14],
  [8, 30],
  [8, 8],
  [9, 10],
  [9, 14],
  [10, 20],
  [10, 9],
  [11, 24],
  [11, 9],
  [12, 6],
  [12, 20],
  [13, 38],
  [13, 6],
  [14, 30],
  [14, 8],
  [15, 30],
  [15, 6],
  [16, 21],
  [17, 89],
  [17, 18],
  [17, 5],
  [18, 12],
  [18, 18],
  [19, 32],
  [19, 30],
  [20, 8.5],
  [20, 14],
  [20, 2.8],
  [20, 6.7],
];

/** The four months before it: each month's total spread over its days, as poc.html's pastDaily does. */
function pastSpending(): { date: string; amount: number }[] {
  const totals = [1120, 1240, 1220, 1150];
  const rows: { date: string; amount: number }[] = [];
  totals.forEach((total, i) => {
    const start = dayIn(2026, 6 + i, 25);
    const length = daysBetween(start, dayIn(2026, 7 + i, 25));
    const weights = Array.from({ length }, (_, d) => 1 + ((d * 7 + i * 3) % 5));
    const sum = weights.reduce((a, b) => a + b, 0);
    let left = rm(total);
    weights.forEach((w, d) => {
      const amount = d === length - 1 ? left : Math.round((rm(total) * w) / sum);
      left -= amount;
      rows.push({ date: addDays(start, d), amount });
    });
  });
  return rows;
}

const salaryRow = (date: string, i: number): MoneyRow => ({
  id: `salary-${i}`,
  what: "Salary",
  amount: rm(3300),
  date,
});

export const SALARY: RepeatSource = {
  id: "salary",
  name: "Salary",
  day: 25,
  startsPayMonth: true,
  steps: [{ from: "2026-06-25", amount: rm(3300) }],
  until: null,
  nextNatural: "2026-11-25",
};

export const payday = (from: string, day: Payday["day"], after?: string, sourceId = "salary"): Payday => ({
  from,
  day,
  sourceId,
  anchors: [],
  ...(after ? { after } : {}),
});

export const AINA_STATE: EngineState = {
  firstStart: "2026-06-25",
  setupOn: "2026-06-25",
  paydays: [payday("2026-06-25", 25)],
  moved: {},
};

export function aina(over: Partial<MoneyFacts> = {}): MoneyFacts {
  return {
    today: TODAY,
    state: AINA_STATE,
    sources: [SALARY],
    moneyIn: [
      ...["2026-06-25", "2026-07-25", "2026-08-25", "2026-09-25", "2026-10-25"].map(salaryRow),
      { id: "logo", what: "Freelance logo job", amount: rm(400), date: "2026-08-30" },
    ],
    spending: [
      ...pastSpending(),
      ...THIS_MONTH.map(([d, ringgit]) => ({ date: addDays("2026-10-25", d), amount: rm(ringgit) })),
    ],
    commitments: [
      { id: "rent", what: "Rent", amount: rm(750), day: 1, from: "2024-03-01", until: null },
      { id: "myvi", what: "Myvi loan", amount: rm(550), day: 5, from: "2020-04-01", until: "2027-03-31" },
      { id: "ptptn", what: "PTPTN", amount: rm(200), day: 10, from: "2023-07-01", until: null },
      { id: "spay", what: "SPayLater", amount: rm(180), day: 11, from: "2026-11-01", until: "2027-01-31" },
      { id: "phone", what: "Phone", amount: rm(50), day: 20, from: "2023-06-01", until: null },
      { id: "mum", what: "To Mum", amount: rm(300), day: 25, from: "2022-01-01", until: null },
    ],
    plan: [{ id: "plan-1", from: "2026-06-25", keep: 20 }],
    ...over,
  };
}

/**
 * A first month: set up on `setupOn`, her last payday the 25 October row, RM 3,300 in. One commitment of RM 2,030 on
 * the 20th, so it leaves once and free to spend stays RM 1,016 in each case the design's first-month table lists.
 */
export function firstMonth(
  setupOn: string,
  over: Partial<MoneyFacts> = {},
  state: Partial<EngineState> = {},
): MoneyFacts {
  return {
    today: setupOn,
    state: {
      firstStart: "2026-10-25",
      setupOn,
      paydays: [payday("2026-10-25", 25)],
      moved: {},
      ...state,
    },
    sources: [{ ...SALARY, steps: [{ from: "2026-10-25", amount: rm(3300) }] }],
    moneyIn: [{ id: "salary-0", what: "Salary", amount: rm(3300), date: "2026-10-25" }],
    spending: [],
    commitments: [{ id: "all", what: "All of them", amount: rm(2030), day: 20, from: "2026-10-01", until: null }],
    plan: [{ id: "plan-1", from: "2026-10-25", keep: 20 }],
    ...over,
  };
}

/** Aina's facts as a command reads them: with what ties each Salary row to its natural date. */
export function ainaCommands(over: Partial<CommandFacts> = {}): CommandFacts {
  const facts = aina();
  const postings: Posting[] = facts.moneyIn
    .filter((row) => row.what === "Salary")
    .map((row) => ({ recordId: row.id, sourceId: "salary", natural: row.date, kind: "repeat", of: null }));
  return { ...facts, postings, trashed: { commitments: [], plan: [] }, ...over };
}

/** The clock moves on, and every row due by then lands, oldest first: the tick, as far as a test needs it. */
export function tickTo(facts: CommandFacts, today: string): CommandFacts {
  const moneyIn = [...facts.moneyIn];
  const postings = [...facts.postings];
  const sources = facts.sources.map((source) => {
    let at = source;
    while (at.nextNatural && landsOn(at, facts.state, at.nextNatural) <= today) {
      const id = `${at.id}-${at.nextNatural}`;
      const natural = at.nextNatural;
      moneyIn.push({ id, what: at.name, amount: amountOn(at, natural), date: landsOn(at, facts.state, natural) });
      postings.push({ recordId: id, sourceId: at.id, natural, kind: "repeat", of: null });
      at = { ...at, nextNatural: nextDue(at, facts.state, natural)?.natural ?? null };
    }
    return at;
  });
  return { ...facts, today, moneyIn, postings, sources };
}

/** What a command that comes to nothing writes. */
export const NOTHING: MoneyEffects = {
  inserts: [],
  patches: [],
  deletes: [],
  restores: [],
  sources: [],
  state: null,
  notices: [],
};

export function effects(facts: CommandFacts, command: MoneyCommand, actor: Actor = "person"): MoneyEffects {
  const result = applyCommand(facts, command, actor);
  assert.ok(result.ok, result.ok ? "" : result.refusal);
  return result.effects;
}

/** The facts once a command has been written. */
export const run = (facts: CommandFacts, command: MoneyCommand, actor: Actor = "person") =>
  applyEffects(facts, effects(facts, command, actor));

export function refusal(facts: CommandFacts, command: MoneyCommand): string {
  const result = applyCommand(facts, command, "person");
  assert.ok(!result.ok, "It should have been refused.");
  return result.refusal;
}
