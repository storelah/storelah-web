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
