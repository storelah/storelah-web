/**
 * Local days as YYYY-MM-DD strings, the money engine's one date type. They compare correctly as strings, so the engine
 * uses `<` and `>` on them directly. No clock and no time zone here: today is always passed in.
 */
import { addDays, MONTH_NAMES } from "../clock";

export { addDays };

/** A local day, YYYY-MM-DD. */
export type Ymd = string;

/** The day of the month something falls on: 1 to 31, or the month's last day. */
export type MonthDay = number | "last";

const pad = (n: number, width = 2) => String(n).padStart(width, "0");
const yearAndMonth = (date: Ymd) => ({ year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) });
const instant = (date: Ymd) => Date.parse(`${date}T00:00:00Z`);

/** That day in a month (1-12). A day the month doesn't have falls on its last day. */
export function dayIn(year: number, month: number, day: MonthDay): Ymd {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${pad(year, 4)}-${pad(month)}-${pad(day === "last" ? last : Math.min(day, last))}`;
}

/** That day in the month after `date`. It asks for the day again, so 31 Jan, 28 Feb, 31 Mar. */
export function nextMonth(date: Ymd, day: MonthDay): Ymd {
  const { year, month } = yearAndMonth(date);
  return month === 12 ? dayIn(year + 1, 1, day) : dayIn(year, month + 1, day);
}

function previousMonth(date: Ymd, day: MonthDay): Ymd {
  const { year, month } = yearAndMonth(date);
  return month === 1 ? dayIn(year - 1, 12, day) : dayIn(year, month - 1, day);
}

/** The first date on that day of a month, on or after `date`. */
export function onOrAfter(date: Ymd, day: MonthDay): Ymd {
  const { year, month } = yearAndMonth(date);
  const here = dayIn(year, month, day);
  return here >= date ? here : nextMonth(here, day);
}

/** The last date on that day of a month, on or before `date`. */
export function onOrBefore(date: Ymd, day: MonthDay): Ymd {
  const { year, month } = yearAndMonth(date);
  const here = dayIn(year, month, day);
  return here <= date ? here : previousMonth(here, day);
}

/** Whole days from `a` to `b`, negative when `b` comes first. */
export const daysBetween = (a: Ymd, b: Ymd): number => Math.round((instant(b) - instant(a)) / 86_400_000);

/** The calendar months a range of days touches, first to last, as `{ year, month }` (1-12). */
export function monthsTouching(from: Ymd, to: Ymd): { year: number; month: number }[] {
  const months: { year: number; month: number }[] = [];
  let { year, month } = yearAndMonth(from);
  const end = yearAndMonth(to);
  while (year < end.year || (year === end.year && month <= end.month)) {
    months.push({ year, month });
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

export const yearOf = (date: Ymd): number => yearAndMonth(date).year;

/** "July" */
export const monthName = (date: Ymd): string => MONTH_NAMES[yearAndMonth(date).month - 1];

/** "Jul" */
export const monthShort = (date: Ymd): string => monthName(date).slice(0, 3);

/** "31 Jan" */
export const dayMonth = (date: Ymd): string => `${Number(date.slice(8, 10))} ${monthShort(date)}`;

/** "1st", "22nd", "Last day" */
export function dayWord(day: MonthDay): string {
  if (day === "last") return "Last day";
  const teens = day % 100 >= 11 && day % 100 <= 13;
  const ending = teens ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[day % 10];
  return `${day}${ending ?? "th"}`;
}
