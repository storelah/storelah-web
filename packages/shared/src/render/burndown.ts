/** The pure half of a burn-down (web: BurndownComponent.tsx): where the period stands and the two lines it draws. */
import type { DayBucket } from "../records/component-data";
import type { DayRange } from "../records/shape";
import { addLocalDays } from "../format";

/** The dash of the even-pace line (dashed unless the config asks for solid); undefined draws it solid. */
export function paceDash(style: "dashed" | "solid" | undefined): [number, number] | undefined {
  return style === "solid" ? undefined : [5, 5];
}

/** Days from `from` up to (not including) `to`. */
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Where the period stands: spent so far, what is left, and where today's pace ends up. */
export function burndownPace(budget: number, range: DayRange, today: string, spent: number) {
  const total = Math.max(1, daysBetween(range.from, range.to));
  // Days gone, today included; 0 before the period starts, all of them once it has ended.
  const elapsed = Math.max(0, Math.min(total, daysBetween(range.from, today) + 1));
  const projected = elapsed === 0 ? spent : (spent / elapsed) * total;
  const tone: "ok" | "warn" | "bad" = spent > budget ? "bad" : projected > budget ? "warn" : "ok";
  return { total, elapsed, left: budget - spent, projected, tone };
}

/**
 * Everything a burn-down draws for `budget` over `range`: the pace, what is spent (days up to today), each day of the
 * period, the running total day by day (null after today: those days have not happened) and the even-pace line.
 * `days` comes from dayBuckets (sum) over `range`, only days with entries.
 */
export function burndownSeries(budget: number, range: DayRange, today: string, days: DayBucket[]) {
  const byDay = new Map(days.map((d) => [d.day, d.value]));
  const pace = burndownPace(budget, range, today, days.filter((d) => d.day <= today && d.day >= range.from).reduce((s, d) => s + d.value, 0));
  const dates = Array.from({ length: pace.total }, (_, i) => addLocalDays(range.from, i));
  let running = 0;
  const actual = dates.map((d) => {
    if (d > today) return null;
    running += byDay.get(d) ?? 0;
    return Math.round(running * 100) / 100;
  });
  const ideal = dates.map((_, i) => Math.round(((budget * (i + 1)) / pace.total) * 100) / 100);
  return { pace, spent: budget - pace.left, dates, actual, ideal };
}

/** The verdict chip's text; `short` writes an amount as the card does (shortened, with money or a unit). */
export function burndownVerdict(pace: ReturnType<typeof burndownPace>, budget: number, short: (v: number) => string): string {
  if (pace.tone === "bad") return `Over by ${short(-pace.left)}`;
  if (pace.tone === "warn") return `On pace to overspend by ${short(pace.projected - budget)}`;
  return pace.elapsed === 0 ? "Not started" : "On track";
}

/** The corner hint: the budget's amount, with the word "budget" only when the title does not already say it. */
export const burndownHint = (amount: string, title: string) => (/\bbudget\b/i.test(title) ? amount : `${amount} budget`);
