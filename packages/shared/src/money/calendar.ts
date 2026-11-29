/**
 * Pay months. A pay month runs from one payday to the day before the next, whether or not money landed, and is named
 * after the month it ends in. `pm` is its absolute index, 0 the first, so a page's key doesn't shift at midnight on
 * payday.
 *
 * Each pay month has two starts. Its natural start is its identity, and steps and Plan rows are looked up by it. Its
 * shown start is where it draws, which only differs when a person moved that one month. Both come from the engine's
 * state alone: which source's rows have landed doesn't change them.
 */
import type { CurrencyCode } from "./currency";
import { addDays, daysBetween, monthName, nextMonth, onOrBefore, yearOf, type MonthDay, type Ymd } from "./ymd";

/** One change of payday. Removing the source that added it drops it, and gives the old starts back. */
export type Payday = {
  /** The first natural start on this day. */
  from: Ymd;
  day: MonthDay;
  sourceId: string;
  /**
   * The natural start of the last pay month on the day before this one, which then runs up to `from`. Needed because
   * `from` alone can't say it: a new day first landing on 10 Dec follows 25 Oct when set on 15 Nov, and 25 Nov when set
   * on 26 Nov. With none, the old day runs on up to `from`.
   */
  after?: Ymd;
  /**
   * What this change re-anchored, so removing it can put them back, and any row it left where it was, with `was` that
   * row's own date: one already on one of its starts, whose date doesn't mean that pay month, or one it couldn't move.
   */
  anchors: readonly { ref: string; was: Ymd }[];
};

/** `apps.engine_state`. Always read whole, one small object per app. */
export type EngineState = {
  /** Her last payday when she set up: pay month 0's natural start. */
  firstStart: Ymd;
  setupOn: Ymd;
  paydays: readonly Payday[];
  /** Pay months whose start was moved, natural start to shown start. A move stays between its neighbours' starts. */
  moved: Readonly<Record<Ymd, Ymd>>;
  /** The currency setup picked (`money/currency.ts`): only how amounts are written. Absent, as before it, is ringgit. */
  currency?: CurrencyCode;
};

/** What a page and a card need to know about a pay month's dates. */
export type PayMonthInfo = {
  key: number;
  natural: Ymd;
  from: Ymd;
  to: Ymd;
  length: number;
  name: string;
  year: number;
};

/** Past any window a card or a wheel offers: a hundred years. It stops a key from a URL walking forever. */
export const MAX_PM = 1200;

function assertPm(pm: number) {
  if (!Number.isInteger(pm) || pm < 0 || pm > MAX_PM) throw new RangeError(`Not a pay month: ${pm}`);
}

/**
 * The payday changes in force, in the order they land. Two can't follow the same pay month, so the one added last wins,
 * and dropping it brings the other back.
 */
function paydaysInForce(state: EngineState): Payday[] {
  const paydays = state.paydays.filter(
    (payday, i) => !payday.after || !state.paydays.slice(i + 1).some((later) => later.after === payday.after),
  );
  if (paydays.length === 0) throw new Error("A money app always has a payday.");
  return paydays.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
}

/** The day the pay months run on, once every change in force has landed. */
export function paydayInForce(state: EngineState): MonthDay {
  const paydays = paydaysInForce(state);
  return paydays[paydays.length - 1].day;
}

/** Every natural start in order, with its pay month. It never ends, so the caller breaks out. */
export function* naturalStarts(state: EngineState): Generator<{ natural: Ymd; pm: number }, void> {
  const paydays = paydaysInForce(state);
  let entry = 0;
  let natural = state.firstStart;
  for (let pm = 0; ; pm++) {
    yield { natural, pm };
    while (entry + 1 < paydays.length && paydays[entry + 1].from <= natural) entry += 1;
    const next = nextMonth(natural, paydays[entry].day);
    const change = paydays[entry + 1];
    natural = change && (next >= change.from || next > (change.after ?? change.from)) ? change.from : next;
  }
}

export function naturalStart(state: EngineState, pm: number): Ymd {
  assertPm(pm);
  for (const start of naturalStarts(state)) if (start.pm === pm) return start.natural;
  throw new RangeError(`Not a pay month: ${pm}`);
}

/** Where a natural start shows, now that its month may have moved. */
export const shownOf = (state: EngineState, natural: Ymd): Ymd => state.moved[natural] ?? natural;

export const shownStart = (state: EngineState, pm: number): Ymd => shownOf(state, naturalStart(state, pm));

export const shownEnd = (state: EngineState, pm: number): Ymd => addDays(shownStart(state, pm + 1), -1);

export const pmLength = (state: EngineState, pm: number): number =>
  daysBetween(shownStart(state, pm), shownStart(state, pm + 1));

export function pmInfo(state: EngineState, pm: number): PayMonthInfo {
  const natural = naturalStart(state, pm);
  const from = shownOf(state, natural);
  const to = shownEnd(state, pm);
  return { key: pm, natural, from, to, length: daysBetween(from, to) + 1, name: monthName(to), year: yearOf(to) };
}

/** The pay month a date falls in, or null before the first: such a row counts in no pay month. */
export function pmOf(state: EngineState, date: Ymd): number | null {
  let found: number | null = null;
  for (const { natural, pm } of naturalStarts(state)) {
    if (shownOf(state, natural) > date) break;
    found = pm;
  }
  return found;
}

/** The pay month under way today. A clock reading before the first still has one to show. */
export const currentPm = (state: EngineState, today: Ymd): number => pmOf(state, today) ?? 0;

/** Her last payday on `today`: where setup starts pay month 0. */
export const lastPayday = (today: Ymd, day: MonthDay): Ymd => onOrBefore(today, day);
