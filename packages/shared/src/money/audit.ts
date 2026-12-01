/**
 * What must always be true of an app's money. The tick holds a source rather than build on a state that fails here, and
 * a command refuses rather than write one. It returns what's wrong, for the logs, and empty means all is well.
 *
 * The figures come from dated steps and rows, so the rule that holds them is `row + its top-ups = step`. A one-off beside
 * a row is outside that sum. A deleted one-off waits in the trash with its posting, so only its row can be missing.
 */
import { MAX_PM, naturalStarts, shownOf, type EngineState } from "./calendar";
import { senWriters } from "./currency";
import type { CommandFacts, Posting } from "./commands";
import { amountOn, landsOn, nameKey, type RepeatSource, type Sen } from "./schedule";
import { today } from "./values";

const notWhole = (amount: Sen | null) => amount !== null && !Number.isSafeInteger(amount);

/** Pay months have no gaps: each starts after the one before. Only a move can put one out of order. */
function calendarProblems(state: EngineState): string[] {
  const lastMove = Object.keys(state.moved).reduce((latest, date) => (date > latest ? date : latest), "");
  const problems: string[] = [];
  let shownBefore = "";
  for (const { natural, pm } of naturalStarts(state)) {
    const shown = shownOf(state, natural);
    if (shown <= shownBefore) problems.push(`Pay month ${pm} starts on ${shown}, not after ${shownBefore}.`);
    shownBefore = shown;
    if (natural > lastMove || pm >= MAX_PM) break;
  }
  return problems;
}

function sourceProblems({ sources }: CommandFacts): string[] {
  const problems: string[] = [];
  const active = sources.filter((source) => !source.until);
  const names = new Map<string, string>();
  for (const { name } of active) {
    const seen = names.get(nameKey(name));
    if (seen) problems.push(`Two active sources are called ${seen}.`);
    names.set(nameKey(name), seen ?? name.trim());
  }
  if (active.filter((source) => source.startsPayMonth).length > 1) problems.push("Two sources start a pay month.");
  for (const { name, steps } of sources) {
    if (steps.length === 0) problems.push(`${name} has no steps.`);
    const dates = new Set<string>();
    for (const { from, amount } of steps) {
      if (dates.has(from)) problems.push(`${name} has two steps on ${from}.`);
      dates.add(from);
      if (notWhole(amount)) problems.push(`A step of ${name} isn't whole sen.`);
    }
  }
  return problems;
}

/** A row added by a source: there's one per natural date, on the date it lands, and with its top-ups it's the step. */
function repeatProblems(facts: CommandFacts, source: RepeatSource, posting: Posting, seen: Set<string>): string[] {
  const { name } = source;
  const { natural, recordId } = posting;
  const problems: string[] = [];
  const key = `${source.id} ${natural}`;
  if (seen.has(key)) problems.push(`${name} has two rows for ${natural}.`);
  seen.add(key);
  if (source.nextNatural && source.nextNatural <= natural) {
    problems.push(`${name}'s next row is ${source.nextNatural}, with a row already for ${natural}.`);
  }
  const row = facts.moneyIn.find(({ id }) => id === recordId);
  if (!row) return [...problems, `${recordId} has no row.`];
  const lands = landsOn(source, facts.state, natural);
  if (row.date !== lands) problems.push(`${name} for ${natural} is on ${row.date}, not ${lands}.`);
  const amountOf = (id: string) => facts.moneyIn.find((other) => other.id === id)?.amount ?? 0;
  const net = facts.postings
    .filter((other) => other.kind === "topup" && other.of === recordId)
    .reduce((sum, other) => sum + amountOf(other.recordId), row.amount ?? 0);
  const step = amountOn(source, natural);
  const say = senWriters(facts.state.currency);
  if (net !== step) problems.push(`${name} on ${natural} comes to ${say.whole(net)}, not ${say.whole(step)}.`);
  return problems;
}

/** A top-up or one-off sits beside a row its source added, and a top-up shows on that row's date. */
function besideProblems(facts: CommandFacts, posting: Posting): string[] {
  const { recordId, of } = posting;
  const problems: string[] = [];
  const base = facts.postings.find((other) => other.recordId === of && other.kind === "repeat");
  if (!base) problems.push(`${recordId} sits beside ${of}, which the source didn't add.`);
  if (posting.kind !== "topup") return problems;
  const row = facts.moneyIn.find(({ id }) => id === recordId);
  if (!row) return [...problems, `${recordId} has no row.`];
  const on = facts.moneyIn.find(({ id }) => id === of)?.date;
  if (on && row.date !== on) problems.push(`${recordId} is on ${row.date}, not ${on} with its row.`);
  return problems;
}

function rowProblems(facts: CommandFacts): string[] {
  const problems = facts.moneyIn.flatMap(({ id, amount }) => (notWhole(amount) ? [`Row ${id} isn't whole sen.`] : []));
  const seen = new Set<string>();
  for (const posting of facts.postings) {
    const source = facts.sources.find(({ id }) => id === posting.sourceId);
    if (!source) problems.push(`${posting.recordId} has no source.`);
    else if (posting.kind === "repeat") problems.push(...repeatProblems(facts, source, posting, seen));
    if (posting.kind !== "repeat") problems.push(...besideProblems(facts, posting));
  }
  return problems;
}

function commitmentProblems({ commitments }: CommandFacts): string[] {
  return commitments.flatMap(({ what, amount, from, until }) => [
    ...(until && until < from ? [`${what} ends on ${until}, before it starts on ${from}.`] : []),
    ...(notWhole(amount) ? [`${what} isn't whole sen.`] : []),
  ]);
}

function planProblems({ plan }: CommandFacts): string[] {
  if (plan.length === 0) return ["The Plan has no rows."];
  const problems: string[] = [];
  const dates = new Set<string>();
  for (const { from, save, keep } of plan) {
    if (dates.has(from)) problems.push(`The Plan has two rows on ${from}.`);
    dates.add(from);
    if (typeof save === "number") {
      if (!Number.isInteger(save) || save < 0) problems.push(`A Plan row can't save ${save} sen.`);
    } else if (typeof keep !== "number" || !Number.isInteger(keep) || keep < 0 || keep > 100) {
      problems.push(`A Plan row from ${from} has no amount to save.`);
    }
  }
  return problems;
}

function figureProblems(facts: CommandFacts): string[] {
  const { free, pool, limit } = today(facts);
  if (![free, pool, limit].every(Number.isFinite)) return ["Today's figures aren't a figure."];
  const say = senWriters(facts.state.currency);
  return pool > free ? [`The pool of ${say.whole(pool)} is above free to spend, ${say.whole(free)}.`] : [];
}

/** Everything wrong with these facts. */
export function audit(facts: CommandFacts): string[] {
  if (facts.state.paydays.length === 0) return ["The app has no payday."];
  return [
    ...calendarProblems(facts.state),
    ...sourceProblems(facts),
    ...rowProblems(facts),
    ...commitmentProblems(facts),
    ...planProblems(facts),
    ...figureProblems(facts),
  ];
}
