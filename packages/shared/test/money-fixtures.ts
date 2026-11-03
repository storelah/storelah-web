// Aina's sample (src/templates/expenses-sample.ts) and what the money tests do with it.
import type { EngineState } from "../src/money/calendar";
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
import { aina, AINA_STATE, payday, rm, SALARY, TODAY } from "../src/templates/expenses-sample";
import type { MoneyFacts, MoneyRow } from "../src/money/values";
import { addDays, dayIn, daysBetween } from "../src/money/ymd";

export { aina, AINA_STATE, payday, rm, SALARY, TODAY };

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
