/**
 * The figures a money card can show, worked out from plain facts: `today(facts)`, `payMonth(facts, pm)` and
 * `limitOn(facts, day)`. A card only picks these named outputs, so it can't compute a money figure of its own. Amounts
 * are whole sen, and a row with no amount counts as 0.
 */
import { currentPm, pmInfo, pmOf, shownEnd, type EngineState, type PayMonthInfo } from "./calendar";
import { expectedRows, nameKey, type ExpectedRow, type RepeatSource, type Sen } from "./schedule";
import {
  addDays,
  dayIn,
  dayMonth,
  daysBetween,
  monthShort,
  monthsTouching,
  onOrAfter,
  yearOf,
  type MonthDay,
  type Ymd,
} from "./ymd";

/** What a calendar card says about a row in Money in, as the server knows it: who added it and when it last changed. */
export type RowAbout = {
  by: "app" | "you";
  /** The day it repeats on, for a row its source posted. */
  repeats?: MonthDay;
  /** The source a top-up was added to. */
  addedTo?: string;
  /** The app zone's wall clock, "YYYY-MM-DDTHH:MM". */
  edited?: string;
  /** Posted by the source that starts the pay month: the day sheet's "Total salary" (`poc.html` v88 isSalary). */
  salary?: boolean;
};

/** A row in Money in, on its day (its `occurred_at`'s local date). */
export type MoneyRow = { id: string; what: string; amount: Sen | null; date: Ymd; about?: RowAbout };

/** Spending on a day: one row, or a day's sum as one row. */
export type SpendRow = { date: Ymd; amount: Sen | null };

export type CommitmentRow = {
  id: string;
  what: string;
  amount: Sen | null;
  day: MonthDay;
  from: Ymd;
  until: Ymd | null;
};

/**
 * A row of the Plan: what is saved each pay month from a natural start, a set amount (`save`, revision 10, the founder's
 * model: never a share). A row from before revision 10 that the upgrade hasn't converted yet holds its share of what's
 * left after commitments in percent (`keep`), which still counts until it is.
 */
export type PlanRow = { id: string; from: Ymd; save?: Sen | null; keep?: number | null };

/** All an app's money facts, read once. `today` is always passed in. */
export type MoneyFacts = {
  today: Ymd;
  state: EngineState;
  sources: readonly RepeatSource[];
  moneyIn: readonly MoneyRow[];
  spending: readonly SpendRow[];
  commitments: readonly CommitmentRow[];
  plan: readonly PlanRow[];
};

/** What's on a date of the calendar: money in, posted or expected, and commitments, whose amount reads positive. */
export type DayItem =
  | { type: "in"; what: string; amount: Sen; expected: false; id: string; about?: RowAbout; salary?: boolean }
  | { type: "in"; what: string; amount: Sen; expected: true; sourceId: string; natural: Ymd; day?: MonthDay; salary?: boolean }
  | {
      type: "out";
      what: string;
      amount: Sen;
      expected: boolean;
      id: string;
      day: MonthDay;
      from: Ymd;
      /** The day before a later row of its name takes over, else its own Until. */
      until: Ymd | null;
    };

export type PayMonthDay = {
  date: Ymd;
  spent: Sen;
  when: "past" | "today" | "later";
  /** The Daily limit as it stood that morning. Null on a day still to come, and on one before setup. */
  limit: Sen | null;
  items: DayItem[];
  /**
   * On a day still to come, what the pay month before spent on its same day, counted from payday (day 1 against day 1;
   * board round 77, the chart's "Last month"). Null when it spent nothing then, the day was before setup or isn't known
   * yet, that month was shorter, there is no month before, and on every day that has come.
   */
  last: Sen | null;
  /** The date `last` was spent on. */
  lastDate: Ymd | null;
};

export type PayMonthValues = PayMonthInfo & {
  /** "This November" for the pay month under way; others by their month, with the year only when it isn't that one's. */
  title: string;
  /** The month it ends in, short: "Nov" ("This Nov pay month", round 93). */
  short: string;
  /** What counts this pay month: its rows, expected rows due by today, and all expected rows in a later pay month. */
  moneyIn: Sen;
  /** The calendar's Money in, which also shows what's still to land this pay month. */
  moneyInShown: Sen;
  commitments: Sen;
  spent: Sen;
  /** Money in less commitments and spending. It can go below 0. */
  kept: Sen;
  /** What the bar draws. */
  keptShown: Sen;
  /**
   * Board round 75b (Salary breakdown's "Bar and tree"): in a pay month still running or to come, free to spend less
   * what has been spent so far, never below 0 ("Remaining free to spend" under To spend since revision 11; "Still free
   * to spend" and a later month's "Free to spend" before). 0 once finished.
   */
  stillFree: Sen;
  /** The savings planned for it, less whatever spending past free to spend has eaten; 0 once finished. */
  savings: Sen;
  /** Whether spending has eaten into the savings planned, in the pay month under way. */
  savingsEaten: boolean;
  /** The savings as a share of what's left after commitments, in whole percent: words only, never asked. */
  keepPct: number;
  /** The savings planned: the Plan's amount, at most what's left after commitments. */
  keepAmount: Sen;
  free: Sen;
  perDay: Sen;
  /** What a day ahead may take: today's Daily limit in the pay month under way, `perDay` in a later one, none once passed. */
  forecast: Sen | null;
  /** What was spent a day on average, over the whole pay month. */
  spentPerDay: Sen;
  days: PayMonthDay[];
  /** The commitments whose first payment after their end would have fallen in this pay month. */
  ended: string[];
  /** Its natural start, when this month's start was moved. */
  movedFrom: Ymd | null;
  movedNote: string | null;
};

export type TodayValues = {
  key: number;
  /** Pay month 0: only the share of free for the days left counts. */
  firstMonth: boolean;
  moneyIn: Sen;
  commitments: Sen;
  keepPct: number;
  keepAmount: Sen;
  /** Money in less the pay month's commitments, never below 0: what the savings come out of. */
  afterCommitments: Sen;
  free: Sen;
  perDay: Sen;
  length: number;
  daysLeft: number;
  /** The pay month's days after today: Home's apps page says them as "9 days to payday" (`poc.html` appsGrid). */
  daysAfterToday: number;
  /** What the limit shares out. It's `free`, except in a first month. */
  pool: number;
  limit: Sen;
  left: Sen;
  over: boolean;
  overBy: Sen;
  /** How much of today's limit is left, 0 to 1. */
  leftShare: number;
  spentBefore: Sen;
  spentToday: Sen;
  /** All spent this pay month, today included: Spent. */
  spent: Sen;
  hasSpentToday: boolean;
  pastIt: boolean;
  cutDown: boolean;
  onTrack: boolean;
  /**
   * How far the spending before today is past the plan's pace (`poc.html` pmSum): what was spent less what the days
   * so far had to spend at the plan's rate, in whole ringgit as she reads it, at least RM 1; 0 while on track.
   */
  overPlan: Sen;
  /**
   * The same as a share of what the plan's pace allowed before today (0.17 is 17% past it), unrounded; 0 while on track
   * or before a day has gone. What a notification rule's "more than 10% over plan" reads (notify/rules.ts).
   */
  overPlanShare: number;
};

const sen = (amount: Sen | null | undefined): Sen => amount ?? 0;
const ringgit = (amount: number) => Math.round(amount / 100);
/** "3,300", in whole ringgit, as her screens say a figure. */
export const rm = (amount: Sen) => ringgit(amount).toLocaleString("en");
/** The same, with its sen when it has them: "180.50". For one row's own amount, where rounding would misquote it. */
export const rmExact = (amount: Sen): string => {
  const cents = Math.abs(amount) % 100;
  return cents === 0 ? rm(amount) : `${rm(amount - (amount % 100))}.${String(cents).padStart(2, "0")}`;
};
const later = (a: Ymd, b: Ymd) => (a > b ? a : b);

function spentByDay(spending: readonly SpendRow[]): Map<Ymd, Sen> {
  const days = new Map<Ymd, Sen>();
  for (const row of spending) days.set(row.date, (days.get(row.date) ?? 0) + sen(row.amount));
  return days;
}

function spentBetween(spending: readonly SpendRow[], from: Ymd, to: Ymd): Sen {
  let sum = 0;
  for (const row of spending) if (row.date >= from && row.date <= to) sum += sen(row.amount);
  return sum;
}

type CommitmentEvent = { date: Ymd; row: CommitmentRow };

/** What leaves from `from` to `to`: per name, the newest row started by each payment, unless it has ended. */
export function commitmentEvents(list: readonly CommitmentRow[], from: Ymd, to: Ymd): CommitmentEvent[] {
  const events: CommitmentEvent[] = [];
  for (const { year, month } of monthsTouching(from, to)) {
    const newest = new Map<string, CommitmentEvent>();
    for (const row of list) {
      const date = dayIn(year, month, row.day);
      if (date < from || date > to || row.from > date) continue;
      const key = nameKey(row.what);
      // Asked of the whole name: a newer row on another day may have no date in this month or this range to compete with.
      if (list.some((other) => nameKey(other.what) === key && other.from > row.from && other.from <= date)) continue;
      const held = newest.get(key);
      if (!held || row.from > held.row.from) newest.set(key, { date, row });
    }
    for (const event of newest.values()) if (!event.row.until || event.date <= event.row.until) events.push(event);
  }
  return events;
}

/** The rows in effect on a date, by name: the newest started by then, unless it has ended. */
export function inEffectOn(list: readonly CommitmentRow[], date: Ymd): Map<string, CommitmentRow> {
  const newest = new Map<string, CommitmentRow>();
  for (const row of list) {
    if (row.from > date) continue;
    const key = nameKey(row.what);
    const held = newest.get(key);
    if (!held || row.from > held.from) newest.set(key, row);
  }
  for (const [key, row] of newest) if (row.until && row.until < date) newest.delete(key);
  return newest;
}

/** A commitment's end: a later row of its name takes over the day before it starts, or its own Until, or none. */
function commitmentUntil(list: readonly CommitmentRow[], row: CommitmentRow): Ymd | null {
  let next: Ymd | null = null;
  for (const other of list) {
    if (nameKey(other.what) !== nameKey(row.what) || other.from <= row.from) continue;
    if (!next || other.from < next) next = other.from;
  }
  return next ? addDays(next, -1) : row.until;
}

/** "SPayLater ended 31 Jan": once, in the pay month its first payment after its end would have fallen in. */
function endedLines(list: readonly CommitmentRow[], from: Ymd, to: Ymd): string[] {
  const lines = new Map<string, string>();
  for (const row of list) {
    const until = row.until;
    if (!until) continue;
    const key = nameKey(row.what);
    // A name's end is its newest row's. An older row has been taken over from, so its own Until says nothing now.
    if (list.some((other) => nameKey(other.what) === key && other.from > row.from)) continue;
    const firstMissed = onOrAfter(addDays(until, 1), row.day);
    if (firstMissed >= from && firstMissed <= to) lines.set(key, `${row.what} ended ${dayMonth(until)}`);
  }
  return [...lines.values()];
}

/** The Plan's row for a pay month, by its natural start: the newest row started by then, else the first. */
export function planOn(plan: readonly PlanRow[], natural: Ymd): PlanRow | null {
  let at: PlanRow | null = null;
  let first: PlanRow | null = null;
  for (const row of plan) {
    if (!first || row.from < first.from) first = row;
    if (row.from <= natural && (!at || row.from >= at.from)) at = row;
  }
  return at ?? first;
}

/**
 * What a Plan row puts away from `afterCommitments`: its amount, never more than there is; a row from before revision
 * 10, its share of it.
 */
export function savingsOf(row: PlanRow | null, afterCommitments: Sen): Sen {
  if (!row) return 0;
  if (typeof row.save === "number") return Math.max(0, Math.min(row.save, afterCommitments));
  return Math.round((afterCommitments * (row.keep ?? 0)) / 100);
}

type MonthFigures = {
  rows: MoneyRow[];
  expected: ExpectedRow[];
  moneyIn: Sen;
  moneyInShown: Sen;
  events: CommitmentEvent[];
  commitments: Sen;
  keepPct: number;
  keepAmount: Sen;
  free: Sen;
};

function monthFigures(facts: MoneyFacts, info: PayMonthInfo): MonthFigures {
  const rows = facts.moneyIn.filter((row) => row.date >= info.from && row.date <= info.to);
  const expected = expectedRows(facts.sources, facts.state, info.from, info.to);
  const posted = rows.reduce((sum, row) => sum + sen(row.amount), 0);
  const isLater = info.key > currentPm(facts.state, facts.today);
  const counted = expected.filter((row) => isLater || row.date <= facts.today);
  const moneyIn = counted.reduce((sum, row) => sum + row.amount, posted);
  const moneyInShown = expected.reduce((sum, row) => sum + row.amount, posted);
  const events = commitmentEvents(facts.commitments, info.from, info.to);
  const commitments = events.reduce((sum, event) => sum + sen(event.row.amount), 0);
  const afterCommitments = Math.max(0, moneyIn - commitments);
  const keepAmount = savingsOf(planOn(facts.plan, info.natural), afterCommitments);
  const keepPct = afterCommitments > 0 ? Math.round((keepAmount * 100) / afterCommitments) : 0;
  return {
    rows,
    expected,
    moneyIn,
    moneyInShown,
    events,
    commitments,
    keepPct,
    keepAmount,
    free: afterCommitments - keepAmount,
  };
}

/**
 * What the Daily limit shares out in a pay month, and the first day it counts from. A first month only has the share
 * of free for the days from setup, or from its start if that's later, so spending to plan never lowers tomorrow.
 * Spending before that day counts in Spent and Kept, not here.
 */
function limitBasis(facts: MoneyFacts, info: PayMonthInfo, free: Sen): { from: Ymd; pool: number } {
  if (info.key !== 0) return { from: info.from, pool: free };
  const from = later(facts.state.setupOn, info.from);
  return { from, pool: (free * Math.max(0, daysBetween(from, info.to) + 1)) / info.length };
}

/** The Daily limit, unrounded: what's left of the pool over the days left. A first month says it in whole ringgit. */
function morningLimit(info: PayMonthInfo, pool: number, spentBefore: Sen, day: Ymd) {
  const daysLeft = Math.max(1, daysBetween(day, info.to) + 1);
  const exact = Math.max(0, pool - spentBefore) / daysLeft;
  return { daysLeft, exact, limit: info.key === 0 ? ringgit(exact) * 100 : Math.round(exact) };
}

/** This morning's Daily limit in the pay month under way, counted from the first day it stood, and what it counted. */
function todayLimit(facts: MoneyFacts, info: PayMonthInfo, countsFrom: Ymd, pool: number) {
  const morning = later(facts.today, countsFrom);
  const counted = spentBetween(facts.spending, countsFrom, addDays(morning, -1));
  return { ...morningLimit(info, pool, counted, morning), counted };
}

/** "This November", "December", "January 2027": the year only when it isn't the pay month under way's. */
function payMonthTitle(facts: MoneyFacts, info: PayMonthInfo, current: number): string {
  if (info.key === current) return `This ${info.name}`;
  return info.year === yearOf(shownEnd(facts.state, current)) ? info.name : `${info.name} ${info.year}`;
}

function dayItems(facts: MoneyFacts, figures: MonthFigures, date: Ymd): DayItem[] {
  const items: DayItem[] = [];
  for (const row of figures.rows) {
    if (row.date === date) {
      items.push({ type: "in", what: row.what, amount: sen(row.amount), expected: false, id: row.id, ...(row.about ? { about: row.about } : {}), ...(row.about?.salary ? { salary: true } : {}) });
    }
  }
  for (const row of figures.expected) {
    if (row.date === date) {
      const source = facts.sources.find((s) => s.id === row.sourceId);
      items.push({
        type: "in",
        what: row.what,
        amount: row.amount,
        expected: true,
        sourceId: row.sourceId,
        natural: row.natural,
        day: source?.day,
        ...(source?.startsPayMonth ? { salary: true } : {}),
      });
    }
  }
  for (const event of figures.events) {
    if (event.date === date) {
      const { row } = event;
      items.push({
        type: "out",
        what: row.what,
        amount: sen(row.amount),
        expected: date > facts.today,
        id: row.id,
        day: row.day,
        from: row.from,
        until: commitmentUntil(facts.commitments, row),
      });
    }
  }
  return items;
}

export const andList = (words: readonly string[]) =>
  words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}` : (words[0] ?? "");

/** "Kept in Oct and Nov": the months a move of this pay month's start touches, naming only those that have started. */
export function keptTouched(facts: MoneyFacts, pm: number): string {
  const current = currentPm(facts.state, facts.today);
  const started = [pm - 1, pm].filter((at) => at >= 0 && at <= current);
  const kept = started.map((at) => monthShort(shownEnd(facts.state, at)));
  return kept.length ? `Kept in ${andList(kept)}` : "";
}

/** "Moved from 25 Oct. Kept in Oct and Nov changed." */
function movedNote(facts: MoneyFacts, info: PayMonthInfo): string | null {
  if (info.from === info.natural) return null;
  const kept = keptTouched(facts, info.key);
  return `Moved from ${dayMonth(info.natural)}.${kept ? ` ${kept} changed.` : ""}`;
}

/**
 * What the pay month `before` spent on its day `at` (0 is its payday), and that date: none when it spent nothing then,
 * the day falls past its end, is still to come, or came before setup, when nothing was recorded.
 */
function lastOn(facts: MoneyFacts, before: PayMonthInfo, at: number, byDay: Map<Ymd, Sen>): { date: Ymd; spent: Sen } | null {
  const date = addDays(before.from, at);
  if (date > before.to || date > facts.today || date < facts.state.setupOn) return null;
  const spent = byDay.get(date) ?? 0;
  return spent > 0 ? { date, spent } : null;
}

/** One pay month's figures. A page sends these, and they stand whichever pay month is on show. */
export function payMonth(facts: MoneyFacts, pm: number): PayMonthValues {
  const info = pmInfo(facts.state, pm);
  const current = currentPm(facts.state, facts.today);
  const figures = monthFigures(facts, info);
  const { from: countsFrom, pool } = limitBasis(facts, info, figures.free);
  const byDay = spentByDay(facts.spending);

  const before = pm > 0 ? pmInfo(facts.state, pm - 1) : null;
  const days: PayMonthDay[] = [];
  let spent = 0;
  let spentBefore = 0;
  let at = 0;
  for (let date = info.from; date <= info.to; date = addDays(date, 1), at += 1) {
    const onDay = byDay.get(date) ?? 0;
    const counts = date >= countsFrom;
    const limit = counts && date <= facts.today ? morningLimit(info, pool, spentBefore, date).limit : null;
    const when = date < facts.today ? "past" : date === facts.today ? "today" : "later";
    const then = when === "later" && before ? lastOn(facts, before, at, byDay) : null;
    days.push({ date, spent: onDay, when, limit, items: dayItems(facts, figures, date), last: then?.spent ?? null, lastDate: then?.date ?? null });
    spent += onDay;
    if (counts) spentBefore += onDay;
  }

  const kept = figures.moneyIn - figures.commitments - spent;
  const perDay = Math.round(figures.free / info.length);
  const finished = pm < current;
  const savings = finished ? 0 : Math.max(0, Math.min(figures.keepAmount, kept));
  return {
    ...info,
    title: payMonthTitle(facts, info, current),
    short: monthShort(info.to),
    moneyIn: figures.moneyIn,
    moneyInShown: figures.moneyInShown,
    commitments: figures.commitments,
    spent,
    kept,
    keptShown: Math.max(0, kept),
    stillFree: finished ? 0 : Math.max(0, kept - figures.keepAmount),
    savings,
    savingsEaten: pm === current && savings < figures.keepAmount,
    keepPct: figures.keepPct,
    keepAmount: figures.keepAmount,
    free: figures.free,
    perDay,
    forecast: pm < current ? null : pm === current ? todayLimit(facts, info, countsFrom, pool).limit : perDay,
    spentPerDay: Math.round(spent / info.length),
    days,
    ended: endedLines(facts.commitments, info.from, info.to),
    movedFrom: info.from === info.natural ? null : info.natural,
    movedNote: movedNote(facts, info),
  };
}

/** Today's figures, from the pay month under way. */
export function today(facts: MoneyFacts): TodayValues {
  const pm = currentPm(facts.state, facts.today);
  const info = pmInfo(facts.state, pm);
  const figures = monthFigures(facts, info);
  const { from: countsFrom, pool } = limitBasis(facts, info, figures.free);
  const { daysLeft, exact, limit, counted } = todayLimit(facts, info, countsFrom, pool);
  const spentToday = spentBetween(facts.spending, facts.today, facts.today);
  const left = limit - spentToday;
  const over = left < 0;
  const exactPerDay = figures.free / info.length;
  const pastIt = limit <= 0;
  // In whole ringgit, as she reads them: RM 33 against RM 33 is on track, whatever the sen.
  const cutDown = !pastIt && ringgit(exact) < ringgit(exactPerDay);
  const onTrack = !pastIt && !cutDown;
  // The plan's pace: what the days before today had to spend at its rate, the pool less what the days left still have.
  const allowed = pool - exactPerDay * daysLeft;
  const pastPace = counted - allowed;
  return {
    key: pm,
    firstMonth: pm === 0,
    moneyIn: figures.moneyIn,
    commitments: figures.commitments,
    keepPct: figures.keepPct,
    keepAmount: figures.keepAmount,
    afterCommitments: Math.max(0, figures.moneyIn - figures.commitments),
    free: figures.free,
    perDay: Math.round(exactPerDay),
    length: info.length,
    daysLeft,
    daysAfterToday: Math.max(0, daysBetween(facts.today, info.to)),
    pool,
    limit,
    left,
    over,
    overBy: over ? -left : 0,
    leftShare: limit > 0 ? Math.max(0, Math.min(1, left / limit)) : 0,
    spentBefore: spentBetween(facts.spending, info.from, addDays(facts.today, -1)),
    spentToday,
    spent: spentBetween(facts.spending, info.from, facts.today),
    hasSpentToday: spentToday > 0,
    pastIt,
    cutDown,
    onTrack,
    overPlan: onTrack ? 0 : Math.max(1, ringgit(pastPace)) * 100,
    overPlanShare: onTrack || allowed <= 0 ? 0 : Math.max(0, pastPace) / allowed,
  };
}

/**
 * The Daily limit as it stood on a day's morning, in the pay month that day falls in. Null for a day still to come, one
 * in no pay month, and one before setup in a first month, when none stood yet.
 */
export function limitOn(facts: MoneyFacts, day: Ymd): Sen | null {
  if (day > facts.today) return null;
  const pm = pmOf(facts.state, day);
  if (pm === null) return null;
  const info = pmInfo(facts.state, pm);
  const { from, pool } = limitBasis(facts, info, monthFigures(facts, info).free);
  if (day < from) return null;
  return morningLimit(info, pool, spentBetween(facts.spending, from, addDays(day, -1)), day).limit;
}
