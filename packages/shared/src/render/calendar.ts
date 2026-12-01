/** The pure half of a month calendar (web: CalendarComponent.tsx): the month's grid, its name and the heat steps. */
import { MONTH_NAMES } from "../clock";
import { HEAT_SHADES } from "../registry/vocab";

/** Column heads, Monday first. */
export const CALENDAR_WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

/**
 * The month holding `today` (YYYY-MM-DD) as a Monday-first grid: `cells` are blanks (null) up to the 1st, then the
 * day numbers; `keyOf` turns a day number into its YYYY-MM-DD; `month` is "October 2026", built from the date's own
 * numbers (never Intl's text, so server, browser and Hermes agree).
 */
export function calendarMonth(today: string) {
  const [y, m] = today.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const leading = (first.getUTCDay() + 6) % 7;
  const cells: (number | null)[] = [...Array<null>(leading).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  const keyOf = (day: number) => `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { cells, keyOf, month: `${MONTH_NAMES[m - 1]} ${y}` };
}

/**
 * The lowest value of each shade, ascending, at most HEAT_SHADES. Given ones are used as they are; otherwise the
 * month's highest day is split into quarters (whole numbers for counts, so one entry always shows).
 */
export function calendarThresholds(given: number[] | undefined, max: number, whole: boolean): number[] {
  if (given?.length) return given.slice(0, HEAT_SHADES);
  if (max <= 0) return [whole ? 1 : 0.01];
  const raw = Array.from({ length: HEAT_SHADES }, (_, k) => (k === 0 ? (whole ? 1 : 0.01) : (max * k) / HEAT_SHADES));
  const steps = raw.map((t) => (whole ? Math.max(1, Math.ceil(t)) : Math.round(t * 100) / 100));
  return steps.filter((t, i) => i === 0 || t > steps[i - 1]);
}

/**
 * A pay month's or a month's days, `from` to `to` (YYYY-MM-DD), as a Monday-first grid of whole weeks: each cell its
 * day, or null outside them, so the days of the months either side leave their cells empty (`poc.html` `.cd.out`).
 */
export function monthCells(from: string, to: string): (string | null)[] {
  const dayOf = (d: string) => Date.parse(`${d}T00:00:00Z`);
  const lead = (new Date(dayOf(from)).getUTCDay() + 6) % 7;
  const days: string[] = [];
  for (let at = dayOf(from); at <= dayOf(to); at += 86_400_000) days.push(new Date(at).toISOString().slice(0, 10));
  const cells: (string | null)[] = [...Array<null>(lead).fill(null), ...days];
  while (cells.length % 7) cells.push(null);
  return cells;
}

/**
 * The Heatmap's four steps (board round 80, HEAT_STEPS; the founder, 1 Dec: "light blue for light usage to medium blue
 * and bright red if it went over ... Maybe have 3 shades of blue before hitting red"): its breaks in the day's plan,
 * keyed "< 33%", "33–66%", "66–100%", "> 100%". The phone draws revision 10's percent key (`heat.percent`) by these. The
 * spec's own `steps` ([0.5, 1]) and `words` stay as they are for the builds before round 80, which draw three steps:
 * its block's schema holds exactly two steps, so a longer list there would break them.
 */
export const HEAT_CUTS: readonly number[] = [0.33, 0.66, 1];

/**
 * A day's step on Expenses' Heatmap (`poc.html` v88 calPage, HEAT_STEPS): what was spent over the pay month's daily
 * plan, rounded to 3 decimals, against the ascending breaks `steps`: below the first step 1, from it up to and including
 * the second step 2, and so on; past the last, over plan, the last step (`steps.length + 1`). A plan of nothing or less
 * makes any spending the last step. No spending, or a day still to come, has no step (0). With round 78's [0.5, 1]
 * that is "Half / Full / Over plan" (the founder, 29 Nov), 1 to 3; with HEAT_CUTS, 1 to 4.
 */
export function heatStep(spent: number, perDay: number, steps: readonly number[] = HEAT_CUTS, later = false): number {
  if (later || !(spent > 0)) return 0;
  if (!(perDay > 0)) return steps.length + 1;
  const ratio = Math.round((spent / perDay) * 1000) / 1000;
  if (ratio < steps[0]) return 1;
  const at = steps.findIndex((cut, i) => i > 0 && ratio <= cut);
  return at < 0 ? steps.length + 1 : at + 1;
}

/** "73% of the daily plan", or "over the daily plan" with no plan to measure by (`poc.html` v88 calPage's label). */
export function heatWords(spent: number, perDay: number): string {
  return perDay > 0 ? `${Math.round((spent / perDay) * 100)}% of the daily plan` : "over the daily plan";
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

/**
 * The Heatmap key's words for its breaks, one more than there are, in percentages of the daily plan (board round 78,
 * heatKey): "< 50%", "50–100%", "> 100%" for 0.5 and 1; "< 33%", "33–66%", "66–100%", "> 100%" for HEAT_CUTS.
 */
export const heatKeyWords = (steps: readonly number[]): string[] => [
  `< ${pct(steps[0])}`,
  ...steps.slice(1).map((cut, i) => `${Math.round(steps[i] * 100)}–${pct(cut)}`),
  `> ${pct(steps[steps.length - 1])}`,
];

/** To-do's month shading (`poc.html` v88 tdMonthPage, `ld1` to `ld5`): how many to-dos are left on a date, 1 to 5 or more; 0 for none. */
export const shadeStep = (left: number): 0 | 1 | 2 | 3 | 4 | 5 => (left > 0 ? (Math.min(5, Math.floor(left)) as 1 | 2 | 3 | 4 | 5) : 0);

/** A calendar's title with the year of the page's end beside it when that isn't today's year: "November 2027". */
export const withYear = (title: string, to: string, today: string): string =>
  to.slice(0, 4) === today.slice(0, 4) ? title : `${title} ${to.slice(0, 4)}`;

/**
 * A day's money in total's words (`poc.html` v88 moneyCard): `salary` ("Total salary") when every row is the salary
 * that starts the pay month, else `other` ("Total money in").
 */
export const moneyTotalWords = (items: readonly { salary?: boolean }[], salary: string, other: string): string =>
  items.length > 0 && items.every((i) => i.salary === true) ? salary : other;
