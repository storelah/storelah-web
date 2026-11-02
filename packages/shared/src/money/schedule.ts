/**
 * What repeats: when each source lands and for how much. No current amount is stored anywhere. A source keeps dated
 * steps, and a row's amount is the step in effect on its natural date. `next_natural` is the cursor: every occurrence
 * before it has a row, and every one from it on is expected.
 */
import { MAX_PM, naturalStarts, shownOf, type EngineState } from "./calendar";
import { addDays, nextMonth, onOrAfter, type MonthDay, type Ymd } from "./ymd";

/** Money, in whole sen. */
export type Sen = number;

export type RepeatStep = { from: Ymd; amount: Sen };

/** A row of `repeat_sources`, as far as the engine reads it. */
export type RepeatSource = {
  id: string;
  name: string;
  day: MonthDay;
  /** Only this source starts a pay month. Its rows land on the natural starts, not on `day`. */
  startsPayMonth: boolean;
  steps: readonly RepeatStep[];
  until: Ymd | null;
  /** The next row's natural date, or null when no more are coming. */
  nextNatural: Ymd | null;
};

/** A row a source will add, or should have added by now. */
export type ExpectedRow = { sourceId: string; what: string; natural: Ymd; date: Ymd; amount: Sen };

/** Far enough to find any step a source could have, so a source of only empty steps stops looking. */
const MAX_EMPTY_OCCURRENCES = 240;

/** The same name, whatever its case or spaces. */
export const nameKey = (name: string): string => name.trim().toLowerCase();

/** What a source comes to on a natural date: nothing before it starts, nothing past its end. */
export function amountOn(source: RepeatSource, natural: Ymd): Sen {
  if (source.until && natural > source.until) return 0;
  let latest: RepeatStep | null = null;
  for (const step of source.steps) {
    if (step.from <= natural && (!latest || step.from >= latest.from)) latest = step;
  }
  return latest?.amount ?? 0;
}

/**
 * Every natural date this source would land on from `from`, whatever its amount. A side source's never end, so the caller
 * breaks out. A starter's end with the pay months, so a `from` that no start reaches can't walk forever.
 */
function* occurrencesFrom(source: RepeatSource, state: EngineState, from: Ymd): Generator<Ymd, void> {
  if (source.startsPayMonth) {
    for (const { natural, pm } of naturalStarts(state)) {
      if (pm > MAX_PM) return;
      if (natural >= from) yield natural;
    }
    return;
  }
  for (let date = onOrAfter(from, source.day); ; date = nextMonth(date, source.day)) yield date;
}

/** Where a natural date lands: moving a pay month's start moves only the rows of the source that starts it. */
export const landsOn = (source: RepeatSource, state: EngineState, natural: Ymd): Ymd =>
  source.startsPayMonth ? shownOf(state, natural) : natural;

/** The natural dates in `from` to `to`, both included, on which this source comes to something. */
export function occurrences(source: RepeatSource, state: EngineState, from: Ymd, to: Ymd): Ymd[] {
  const dates: Ymd[] = [];
  for (const natural of occurrencesFrom(source, state, from)) {
    if (natural > to) break;
    if (amountOn(source, natural) !== 0) dates.push(natural);
  }
  return dates;
}

/**
 * The source's next row after the natural date `after`, or its first with none: `natural` is its identity and `due`
 * where it lands. Null when it has stopped.
 */
export function nextDue(source: RepeatSource, state: EngineState, after?: Ymd): { natural: Ymd; due: Ymd } | null {
  const starts = source.steps.map((step) => step.from).sort();
  if (starts.length === 0) return null;
  const from = after && addDays(after, 1) > starts[0] ? addDays(after, 1) : starts[0];
  let tried = 0;
  for (const natural of occurrencesFrom(source, state, from)) {
    if ((source.until && natural > source.until) || tried === MAX_EMPTY_OCCURRENCES) return null;
    if (amountOn(source, natural) !== 0) return { natural, due: landsOn(source, state, natural) };
    tried += 1;
  }
  return null;
}

/** The rows not posted yet that land from `from` to `to`, both included, by date. */
export function expectedRows(sources: readonly RepeatSource[], state: EngineState, from: Ymd, to: Ymd): ExpectedRow[] {
  const rows: ExpectedRow[] = [];
  for (const source of sources) {
    if (!source.nextNatural) continue;
    for (const natural of occurrencesFrom(source, state, source.nextNatural)) {
      const date = landsOn(source, state, natural);
      if (date > to || (source.until && natural > source.until)) break;
      const amount = amountOn(source, natural);
      if (date >= from && amount !== 0) rows.push({ sourceId: source.id, what: source.name, natural, date, amount });
    }
  }
  return rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
