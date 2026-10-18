/**
 * The pure half of the year and weekday-by-hour heatmaps (web: HeatmapComponent.tsx): the year grid and its month
 * labels, the hour grid's values, and the words each cell is labelled with. Shading steps are ./heat-scale.ts's.
 */
import type { FieldLike } from "../domain/dto";
import type { DayBucket, WeekdayHourBucket } from "../records/component-data";
import type { HeatmapConfig } from "../registry/components";
import { MONTHS, addLocalDays, shortNumber, shortValue } from "../format";

/** Row heads, Monday first. */
export const HEATMAP_WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** Days a year heatmap shows, today included. */
export const YEAR_DAYS = 365;

/** How a cell's value reads: the exact figure in its label, the shortened one in the legend and caption. */
export type HeatFmt = { full: (v: number) => string; short: (v: number) => string };

export function heatmapFormat(config: Pick<HeatmapConfig, "aggregate">, field?: Pick<FieldLike, "type" | "options">): HeatFmt {
  const sum = config.aggregate === "sum";
  const round = (v: number) => Math.round(v * 100) / 100;
  return {
    full: (v) => (sum && field ? shortValue(round(v), field).full : sum ? shortNumber(round(v)).full : `${v} ${v === 1 ? "entry" : "entries"}`),
    short: (v) => (sum && field ? shortValue(round(v), field).short : shortNumber(round(v)).short),
  };
}

/**
 * One heatmap's cells from several collections' (a heatmap with `also`): the same day, or the same weekday and hour,
 * adds up, count and value alike. Days come back in date order, cells by weekday then hour.
 */
export function mergeHeatmapData(parts: readonly { days: DayBucket[]; cells: WeekdayHourBucket[] }[]): { days: DayBucket[]; cells: WeekdayHourBucket[] } {
  if (parts.length === 1) return parts[0];
  const days = new Map<string, DayBucket>();
  const cells = new Map<number, WeekdayHourBucket>();
  for (const part of parts) {
    for (const d of part.days) {
      const at = days.get(d.day);
      days.set(d.day, at ? { day: d.day, count: at.count + d.count, value: Math.round((at.value + d.value) * 100) / 100 } : { ...d });
    }
    for (const c of part.cells) {
      const key = c.weekday * 24 + c.hour;
      const at = cells.get(key);
      cells.set(key, at ? { ...at, count: at.count + c.count, value: Math.round((at.value + c.value) * 100) / 100 } : { ...c });
    }
  }
  return {
    days: [...days.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)),
    cells: [...cells.entries()].sort(([a], [b]) => a - b).map(([, c]) => c),
  };
}

/** Day of the week of a YYYY-MM-DD, ISO-style: 0 Monday .. 6 Sunday. */
const weekdayOf = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;

/**
 * The last YEAR_DAYS days ending `today` as whole weeks (Monday on top): the first day shown, the Monday the grid
 * starts on, how many week columns, and a month's name over the week holding its 1st, unless it would crowd the
 * previous label (the year's first, cut-off month gives way).
 */
export function yearGrid(today: string) {
  const first = addLocalDays(today, 1 - YEAR_DAYS);
  const start = addLocalDays(first, -weekdayOf(first));
  const weeks = Math.ceil((weekdayOf(first) + YEAR_DAYS) / 7);
  const months: { col: number; label: string }[] = [];
  for (let w = 0; w < weeks; w++) {
    const monday = addLocalDays(start, w * 7);
    const firstOfMonth = Array.from({ length: 7 }, (_, i) => addLocalDays(monday, i)).find((d) => d.endsWith("-01") && d >= first && d <= today);
    const label = firstOfMonth ? MONTHS[Number(firstOfMonth.slice(5, 7)) - 1] : w === 0 ? MONTHS[Number(first.slice(5, 7)) - 1] : null;
    if (!label) continue;
    if (months.length && w - months[months.length - 1].col < 3) {
      if (months.length === 1 && months[0].col === 0) months.pop(); // the cut-off first month gives way
      else continue;
    }
    months.push({ col: w, label });
  }
  return { first, start, weeks, months };
}

/** "Sat, 10 Oct 2026", from the date's own numbers (never Intl's text, which differs between server and browser). */
export function heatDayName(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  return `${HEATMAP_WEEKDAYS[weekdayOf(day)]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "12a", "3p": an hour as a short axis label. */
export const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? "a" : "p"}`;
/** "9–10 am", "9 am–12 pm": an hour span for a cell's label. */
export const spanLabel = (from: number, to: number) => {
  const ap = (h: number) => (h % 24 < 12 ? "am" : "pm");
  const h12 = (h: number) => h % 12 || 12;
  return ap(from) === ap(to) ? `${h12(from)}–${h12(to)} ${ap(to)}` : `${h12(from)} ${ap(from)}–${h12(to)} ${ap(to)}`;
};

/** Values per (weekday, bin of `bin` hours), Monday first. A bin's value is the sum of its hours: counts and totals both add up. */
export function hourGrid(cells: WeekdayHourBucket[], bin: 1 | 3): number[][] {
  const grid = Array.from({ length: 7 }, () => Array<number>(24 / bin).fill(0));
  for (const c of cells) {
    if (c.weekday >= 1 && c.weekday <= 7 && c.hour >= 0 && c.hour < 24) grid[c.weekday - 1][Math.floor(c.hour / bin)] += c.value;
  }
  return grid;
}
