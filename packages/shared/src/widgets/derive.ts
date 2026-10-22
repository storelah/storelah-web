/**
 * The numbers a widget shows that its data does not hold as is: a trend, a daily limit, a budget's share, a streak,
 * a week's days, a heatmap's columns, personal bests, an entry list's day groups. Pure functions of (config, data,
 * today), so both apps and the template previews derive the same figures, and the tests pin them without a renderer.
 * Every day is a local YYYY-MM-DD string in the app time zone; `now` is the app zone's wall clock "YYYY-MM-DDTHH:MM"
 * (render/due.ts appNow).
 */
import { addDays, APP_TZ, localIso, MONTH_NAMES } from "../clock";
import { formatDate, MONTHS, WEEKDAYS } from "../format";
import type { DayBucket, SeriesPoint, TableRow } from "../records/component-data";
import type { DayRange } from "../records/shape";
import type { WidgetConfig } from "../registry/types/widget";
import { heatLevel, heatThresholds } from "../render/heat-scale";
import { compareChip } from "../render/summary";
import type { ItemRow, TopValue, WidgetData } from "./data";
import { surfaceOf } from "./surface";

const dayNumber = (day: string) => Date.parse(`${day.slice(0, 10)}T00:00:00Z`) / 86_400_000;
/** Whole days from `a` to `b` (positive when `b` is later). */
const daysBetween = (a: string, b: string) => Math.round(dayNumber(b) - dayNumber(a));
/** The Monday of the week `day` falls in. */
const mondayOf = (day: string) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
/** "Mon 27 Oct", with the year when it is not `today`'s. */
const weekdayDate = (day: string, today: string) =>
  `${WEEKDAYS[weekdayOf(day)]} ${formatDate(day, day.slice(0, 4) !== today.slice(0, 4))}`;
/** "09:05" → "9:05". */
/** A wall time as a line shows it: "09:30:00" → "9:30". */
export const clockTime = (time: string) => time.slice(0, 5).replace(/^0(\d)/, "$1");
const round2 = (v: number) => Math.round(v * 100) / 100;

/** The change against the previous figure: its direction, the percentage as compareChip words it, and whether it is good news. */
export type Trend = { direction: "up" | "down"; pct: string; tone: "ok" | "bad" };

/** Null without a previous figure, with a previous 0, or with no change. */
export function trendOf(
  current: number,
  previous: number | null | undefined,
  goodDirection: "up" | "down" = "up",
): Trend | null {
  if (previous == null || previous === 0 || !Number.isFinite(previous) || current === previous) return null;
  const chip = compareChip(current, previous, goodDirection);
  // compareChip's text is "▲ 12%": the arrow is the direction, the rest the percentage.
  return {
    direction: current > previous ? "up" : "down",
    pct: chip.text.replace(/^[▲▼]\s*/, ""),
    tone: chip.tone === "ok" ? "ok" : "bad",
  };
}

/** Days in the month of `day` (YYYY-MM-DD). */
export function daysInMonth(day: string): number {
  const [y, m] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Days of `range` still to come after today (21 Oct in October: 10). 0 once the range is over. */
export function daysLeft(today: string, range: DayRange): number {
  const from = today < range.from ? addDays(range.from, -1) : today;
  return Math.max(0, daysBetween(from, range.to) - 1);
}

/** A monthly limit spread over the month's days, to the cent. */
export function dailyLimit(monthlyLimit: number, today: string): number {
  return round2(monthlyLimit / daysInMonth(today));
}

/**
 * Spent against a limit: `ratio` the bar's fill (0..1), `pct` the whole percentage spent (above 100 when over),
 * `left` what remains (0 once over), `over` whether spending passed the limit.
 */
export function budgetProgress(
  spent: number,
  limit: number,
): { ratio: number; pct: number; left: number; over: boolean; overBy: number } {
  if (!(limit > 0)) return { ratio: 0, pct: 0, left: 0, over: false, overBy: 0 };
  const raw = Math.max(0, spent) / limit;
  return {
    ratio: Math.min(1, raw),
    pct: Math.round(raw * 100),
    left: round2(Math.max(0, limit - spent)),
    over: spent > limit,
    overBy: round2(Math.max(0, spent - limit)),
  };
}

/** The last `n` days up to today, oldest first, each day's count or value (0 for a day without entries). */
export function lastDays(
  today: string,
  n: number,
  buckets: DayBucket[],
  by: "count" | "value",
): { day: string; value: number; today: boolean }[] {
  const byDay = new Map(buckets.map((b) => [b.day, b[by]]));
  return Array.from({ length: Math.max(0, n) }, (_, i) => {
    const day = addDays(today, i + 1 - n);
    return { day, value: byDay.get(day) ?? 0, today: day === today };
  });
}

export type BarTone = "ink" | "muted" | "bad" | "stub";
export type BarToneRule = { kind: "over_limit"; limit: number } | { kind: "timeline"; todayIndex: number };

/**
 * Each bar's tone: a 0 is a stub. over_limit: a bar above the limit is bad, the rest ink. timeline: the days before
 * today muted, today ink, the days after it stubs.
 */
export function barTones(values: number[], rule: BarToneRule): BarTone[] {
  return values.map((v, i) => {
    if (rule.kind === "timeline" && i > rule.todayIndex) return "stub";
    if (!(v > 0)) return "stub";
    if (rule.kind === "over_limit") return v > rule.limit ? "bad" : "ink";
    return i === rule.todayIndex ? "ink" : "muted";
  });
}

/** This week Monday to Sunday, each day's count or value, its initial ("M"), and where it stands against today. */
export function weekDays(
  today: string,
  buckets: DayBucket[],
  by: "count" | "value",
): { day: string; label: string; value: number; when: "past" | "today" | "future" }[] {
  const byDay = new Map(buckets.map((b) => [b.day, b[by]]));
  const monday = mondayOf(today);
  return Array.from({ length: 7 }, (_, i) => {
    const day = addDays(monday, i);
    return {
      day,
      label: WEEKDAYS[weekdayOf(day)][0],
      value: byDay.get(day) ?? 0,
      when: day < today ? "past" : day === today ? "today" : "future",
    };
  });
}

/** Days this week (Monday to Sunday) with at least one entry: the circles a week_days card fills, and its figure. */
export function weekDaysDone(today: string, buckets: DayBucket[]): number {
  return weekDays(today, buckets, "count").filter((d) => d.value > 0).length;
}

export function weekTotal(days: { value: number }[]): number {
  return round2(days.reduce((sum, d) => sum + d.value, 0));
}

/** "4-day streak", or null below `min` days. */
export function streakLabel(n: number, min = 2): string | null {
  return n >= Math.max(1, min) ? `${n}-day streak` : null;
}

/**
 * The largest `top` groups, largest first (ties by label), each with its share of the total of every group ("40%")
 * and its bar's length against the largest (`ratio`, 0..1). The rest are left out, not folded into an "Other" bar,
 * so the shares of the shown groups can add up to less than 100%. Groups of 0 or less are left out.
 */
export function groupShare(
  groups: SeriesPoint[],
  top = 4,
): { label: string; value: number; share: string; ratio: number }[] {
  const positive = groups.filter((g) => g.value > 0);
  const total = positive.reduce((sum, g) => sum + g.value, 0);
  const sorted = [...positive]
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
    .slice(0, Math.max(0, top));
  const max = sorted[0]?.value ?? 0;
  return sorted.map((g) => ({
    label: g.label,
    value: g.value,
    share: `${Math.round((g.value / total) * 100)}%`,
    ratio: max > 0 ? g.value / max : 0,
  }));
}

/** A to-do's due moment for sorting: undated last. */
const dueKey = (i: ItemRow) => (i.due ? `${i.due}T${i.time ?? "99:99"}` : "~");
const byDue = (a: ItemRow, b: ItemRow) => (dueKey(a) < dueKey(b) ? -1 : dueKey(a) > dueKey(b) ? 1 : 0);
const isOverdue = (i: ItemRow, today: string) => !i.done && !!i.due && i.due < today;

/** What is left to do, how much of it is overdue (due before today), and the open ones soonest first (overdue first). */
export function openItems(items: ItemRow[], today: string): { left: number; overdue: number; next: ItemRow[] } {
  const open = items.filter((i) => !i.done);
  return { left: open.length, overdue: open.filter((i) => isOverdue(i, today)).length, next: [...open].sort(byDue) };
}

/**
 * How many to-dos are open in all for an open_items card: the server's `total` (past the rows it sends), less those
 * ticked off here since it was read (an open_items read sends no done rows, so a done one is a tick not yet read back).
 * An item board's rows hold done ones too: there it is the open rows it holds.
 */
export function openLeft(data: { kind: "open_items" | "item_board"; items: ItemRow[]; total: number }): number {
  if (data.kind === "item_board") return data.items.filter((i) => !i.done).length;
  return Math.max(0, data.total - data.items.filter((i) => i.done).length);
}

/**
 * A widget's data with the to-do `id` changed by `item` (a tick or untick shown at once, before the server is read
 * again); the same object when it does not list it. A change of `done` marks the row `ticked` (its server state is the
 * other one; a second change takes the mark off), so counts made against the server's totals leave it out (openBeyond).
 */
export function withItem(data: WidgetData, id: string, item: Partial<Pick<ItemRow, "done" | "doneAt">>): WidgetData {
  if ((data.kind !== "open_items" && data.kind !== "item_board") || !data.items.some((i) => i.id === id)) return data;
  return {
    ...data,
    items: data.items.map((i) => {
      if (i.id !== id) return i;
      const flips = item.done != null && item.done !== i.done;
      return { ...i, ...item, ...(flips ? { ticked: !i.ticked } : {}) };
    }),
  };
}

/** The to-do `id`'s done state in a widget's data (done, doneAt, ticked), to put back later; undefined when not listed. */
export function itemState(data: WidgetData, id: string): Pick<ItemRow, "done" | "doneAt" | "ticked"> | undefined {
  if (data.kind !== "open_items" && data.kind !== "item_board") return undefined;
  const row = data.items.find((i) => i.id === id);
  return row ? { done: row.done, doneAt: row.doneAt, ticked: row.ticked } : undefined;
}

/**
 * The to-do `id` set back to `state` (itemState's), exactly, with no tick marking: a refused change put back on that row
 * alone, leaving the rest of the data (and any other row's change since) as it is. The same object when not listed.
 */
export function restoreItem(
  data: WidgetData,
  id: string,
  state: Pick<ItemRow, "done" | "doneAt" | "ticked">,
): WidgetData {
  if ((data.kind !== "open_items" && data.kind !== "item_board") || !data.items.some((i) => i.id === id)) return data;
  return { ...data, items: data.items.map((i) => (i.id === id ? { ...i, ...state } : i)) };
}

/**
 * Whether a to-do widget's read holds fewer open rows than the table has (the server caps it): the rest are paged.
 * Counted on the server's side of every row, so a tick shown here but not read back yet changes neither side: an
 * open_items read sends open rows only (each one it holds was open there); an item board's row was open there when it
 * is open and untouched here, or done here by a tick not read back (`ticked`).
 */
export function openBeyond(data: { kind: "open_items" | "item_board"; items: ItemRow[]; total: number }): boolean {
  const seen =
    data.kind === "open_items" ? data.items.length : data.items.filter((i) => (i.ticked ? i.done : !i.done)).length;
  return data.total > seen;
}

/**
 * A table's own rows (GET /api/collections/:id/rows pages, newest first) as a to-do widget's open items, the way the
 * server's widget read makes them (records.ts itemRows): the title, the due day and, for a datetime, its time in the
 * app's zone, done only when the flag is true. Rows already listed (`except`) and done ones are left out. Home's raised
 * band pages on through these once a to-do widget has more open than its own read holds.
 */
export function openItemsFromRows(
  rows: readonly TableRow[],
  cfg: { titleField: string; dueField: string; doneField: string; doneAtField?: string },
  dueType: string | undefined,
  except: ReadonlySet<string> = new Set(),
): ItemRow[] {
  const out: ItemRow[] = [];
  for (const { id, data } of rows) {
    if (except.has(id) || data[cfg.doneField] === true) continue;
    const raw = data[cfg.dueField];
    let due: string | null = null;
    let time: string | null = null;
    if (typeof raw === "string" && raw !== "") {
      const ms = dueType === "datetime" ? Date.parse(raw) : NaN;
      if (!Number.isNaN(ms)) {
        const local = localIso(APP_TZ, new Date(ms));
        due = local.slice(0, 10);
        time = local.slice(11, 16);
      } else due = raw.slice(0, 10);
    }
    out.push({ id, title: data[cfg.titleField], due, time, done: false, doneAt: null });
  }
  return out;
}

export type BoardSectionKey = "overdue" | "today" | "tomorrow" | "later" | "done";

/**
 * A to-do board's sections for one segment, in order, empty ones left out. today: overdue, then due today. upcoming:
 * due tomorrow, then later (undated ones last). done: every done one, most recently done first. Open sections are
 * soonest first.
 */
export function boardSections(
  items: ItemRow[],
  segment: "today" | "upcoming" | "done",
  today: string,
): { key: BoardSectionKey; count: number; items: ItemRow[] }[] {
  const tomorrow = addDays(today, 1);
  const open = items.filter((i) => !i.done).sort(byDue);
  const section = (key: BoardSectionKey, rows: ItemRow[]) => ({ key, count: rows.length, items: rows });
  const sections =
    segment === "today"
      ? [
          section(
            "overdue",
            open.filter((i) => isOverdue(i, today)),
          ),
          section(
            "today",
            open.filter((i) => i.due === today),
          ),
        ]
      : segment === "upcoming"
        ? [
            section(
              "tomorrow",
              open.filter((i) => i.due === tomorrow),
            ),
            section(
              "later",
              open.filter((i) => !i.due || i.due > tomorrow),
            ),
          ]
        : [section("done", items.filter((i) => i.done).sort(byDoneAtDesc))];
  return sections.filter((s) => s.count > 0);
}

/** An instant as ms since the epoch, whatever its offset ("Z", "+08:00"); null when missing or unreadable. */
function instantMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

/** Latest done first, by the instant (not the string: "Z" and "+08:00" forms mix); no readable time last. */
function byDoneAtDesc(a: ItemRow, b: ItemRow): number {
  const x = instantMs(a.doneAt);
  const y = instantMs(b.doneAt);
  if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
  return y - x;
}

/**
 * A due date as a line's grey text: "Yesterday" or "Mon 13 Oct" when past (bad), today's time ("9:00", grey even once
 * it has passed: the day is not over) or "Today", "Tomorrow", then "Mon 27 Oct". Null without a date.
 */
export function dueText(
  now: string,
  due: { date: string; time?: string | null },
): { label: string; tone: "bad" | "neutral" } | null {
  if (!due?.date) return null;
  const today = now.slice(0, 10);
  const n = daysBetween(today, due.date);
  if (n < 0) return { label: n === -1 ? "Yesterday" : weekdayDate(due.date, today), tone: "bad" };
  if (n === 0) return { label: due.time ? clockTime(due.time) : "Today", tone: "neutral" };
  if (n === 1) return { label: "Tomorrow", tone: "neutral" };
  return { label: weekdayDate(due.date, today), tone: "neutral" };
}

/** A due date as a badge on Home's band: "1d ago" (bad), "Today" (warn), "Tomorrow", then "Mon 27 Oct". Null without a date. */
export function dueBand(
  now: string,
  due: { date: string; time?: string | null },
): { label: string; tone: "bad" | "warn" | "neutral" } | null {
  if (!due?.date) return null;
  const today = now.slice(0, 10);
  const n = daysBetween(today, due.date);
  if (n < 0) return { label: `${-n}d ago`, tone: "bad" };
  if (n === 0) return { label: "Today", tone: "warn" };
  if (n === 1) return { label: "Tomorrow", tone: "neutral" };
  return { label: weekdayDate(due.date, today), tone: "neutral" };
}

/** A month label closer than this to the next one is dropped (it would overlap). */
const MONTH_LABEL_GAP = 3;

/**
 * A heatmap's last `weeks` weeks as columns, Monday on top, the current week last (its days after today `future`),
 * and the column each month's label starts at: the first column whose Monday is in that month. The first column's
 * month is only labelled when the next label is MONTH_LABEL_GAP or more columns away.
 */
/** A heatmap day: what it summed (or counted), how many entries it held, and whether it is still to come. */
export type HeatCell = { day: string; value: number; count: number; future: boolean };

export function heatWeeks(
  today: string,
  weeks: number,
  buckets: DayBucket[],
): { columns: HeatCell[][]; months: { col: number; label: string }[] } {
  const byDay = new Map(buckets.map((b) => [b.day, b]));
  const first = addDays(mondayOf(today), -7 * (Math.max(1, weeks) - 1));
  const columns = Array.from({ length: Math.max(1, weeks) }, (_, c) =>
    Array.from({ length: 7 }, (_, r) => {
      const day = addDays(first, c * 7 + r);
      const b = byDay.get(day);
      return { day, value: b?.value ?? 0, count: b?.count ?? 0, future: day > today };
    }),
  );
  const starts: { col: number; label: string }[] = [];
  columns.forEach((col, c) => {
    const month = col[0].day.slice(5, 7);
    if (c === 0 || month !== columns[c - 1][0].day.slice(5, 7))
      starts.push({ col: c, label: MONTHS[Number(month) - 1] });
  });
  const months = starts.length > 1 && starts[1].col < MONTH_LABEL_GAP ? starts.slice(1) : starts;
  return { columns, months };
}

/** How many columns of `cell` and `gap` fit in `width` (at least 1). */
export function heatColumnsFor(width: number, cell: number, gap: number): number {
  if (!(cell > 0)) return 1;
  return Math.max(1, Math.floor((width + gap) / (cell + gap)));
}

/**
 * The weeks a heatmap actually draws: with fixed cells (`fit`, Home's 11 pt squares) as many of its `weeks` as fit the
 * card's measured `width` (heatColumnsFor), else all of them (and before the width is known). Its trend, its shades and
 * the words for them span these weeks, the ones on the screen.
 */
export function heatWeeksDrawn(weeks: number, width: number, fit?: { cell: number; gap: number }): number {
  if (!fit || !(width > 0)) return weeks;
  return Math.max(1, Math.min(weeks, heatColumnsFor(width, fit.cell, fit.gap)));
}

/**
 * A value's shade: 0 for none, then 1..levels, by heat-scale.ts's own steps (heatThresholds: the active days split at
 * their quartiles, or one step per count for small counts with `whole`), spread over the `levels` shades as heatMix
 * spreads them, so the busiest step is always the darkest and days sharing a value share a shade.
 */
export function heatLevels(values: number[], levels = 3, whole = false): (v: number) => 0 | 1 | 2 | 3 {
  const n = Math.max(1, Math.min(3, levels));
  const steps = heatThresholds(undefined, values, whole);
  return (v) => {
    if (!(v > 0)) return 0;
    const level = heatLevel(v, steps);
    return Math.max(1, Math.min(n, Math.round((level * n) / steps.length))) as 1 | 2 | 3;
  };
}

/** A day with anything logged: an entry, even one whose summed field was left blank ("did leg day", no minutes). */
const isActive = (c: { value: number; count: number }) => c.count > 0 || c.value > 0;

/** How many days held anything (a heatmap's active days: none means "Nothing yet"). */
export function activeDays(cells: readonly { value: number; count: number }[]): number {
  return cells.filter(isActive).length;
}

/**
 * Each cell's shade on the heatmap's columns: -1 for a day to come, 0 for none, else 1..3 by its value among the
 * active days' (heatLevels); a day with entries but nothing summed (a workout logged without minutes) still gets the
 * lowest shade, so it shows.
 */
export function heatCellLevels(columns: readonly (readonly HeatCell[])[], whole = false): number[][] {
  const past = columns.flat().filter((c) => !c.future);
  const level = heatLevels(
    past.map((c) => c.value),
    3,
    whole,
  );
  return columns.map((col) => col.map((c) => (c.future ? -1 : isActive(c) ? Math.max(1, level(c.value)) : 0)));
}

/**
 * The total of the heatmap's window (heatWeeks: `weeks` weeks to today) and of the same number of days before it, cut
 * at the same point (null when nothing was logged then).
 */
export function windowTrendTotals(
  buckets: DayBucket[],
  today: string,
  weeks: number,
): { current: number; previous: number | null } {
  const from = addDays(mondayOf(today), -7 * (Math.max(1, weeks) - 1));
  const span = daysBetween(from, today) + 1;
  const before = addDays(from, -span);
  let current = 0;
  let previous = 0;
  let any = false;
  for (const b of buckets) {
    if (b.day >= from && b.day <= today) current += b.value;
    else if (b.day >= before && b.day < from) {
      previous += b.value;
      if (b.count > 0 || b.value !== 0) any = true;
    }
  }
  return { current: round2(current), previous: any ? round2(previous) : null };
}

/**
 * The best value of each group, highest first (ties by group), the earliest day it was reached, each marked recent
 * when reached within the last `recentDays` days (today included; default 30). At most `limit` (default all).
 */
export function personalBests(
  rows: TopValue[],
  opts: { today: string; limit?: number; recentDays?: number },
): (TopValue & { recent: boolean })[] {
  const best = new Map<string, TopValue>();
  for (const r of rows) {
    const b = best.get(r.group);
    if (!b || r.value > b.value || (r.value === b.value && r.day < b.day)) best.set(r.group, r);
  }
  const recentDays = opts.recentDays ?? 30;
  const since = addDays(opts.today, 1 - recentDays);
  return [...best.values()]
    .sort((a, b) => b.value - a.value || a.group.localeCompare(b.group))
    .slice(0, opts.limit ?? Infinity)
    .map((r) => ({ ...r, recent: r.day.slice(0, 10) >= since && r.day.slice(0, 10) <= opts.today }));
}

/** Rows under day headings, newest day first, rows in their given order: "Today", "Yesterday", "19 Oct". */
export function entryGroups<T>(
  rows: T[],
  dayOf: (row: T) => string,
  today: string,
): { key: string; label: string; rows: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const day = dayOf(row).slice(0, 10);
    groups.set(day, [...(groups.get(day) ?? []), row]);
  }
  const yesterday = addDays(today, -1);
  return [...groups.keys()]
    .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
    .map((key) => ({
      key,
      label:
        key === today
          ? "Today"
          : key === yesterday
            ? "Yesterday"
            : formatDate(key, key.slice(0, 4) !== today.slice(0, 4)),
      rows: groups.get(key)!,
    }));
}

/** A title with "{month}" as the current month's name: "October". */
export function expandTitle(title: string, today: string): string {
  return title.replace(/\{month\}/g, MONTH_NAMES[Number(today.slice(5, 7)) - 1] ?? "");
}

const plain = (n: number) => String(round2(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/**
 * The card's big figure (null for a list) and a plain caption under it (no currency: the web's fallback card and
 * accessibility labels; the Expo blocks build their own words). total: the period's figure ("of 3,000 · 10 days
 * left" with a limit); daily_bars: today's; group_share: the total; open_items / item_board: open ones ("1
 * overdue"); week_bars: the week's total; week_days: the week's total ("of 4" with a goal); heatmap: the total over
 * the card's own weeks (heatmapWeeks, Monday-aligned as the phone draws them); entries and top_values: none.
 */
export function widgetHeadline(
  cfg: WidgetConfig,
  data: WidgetData,
  today: string,
): { value: number | null; caption?: string } {
  switch (data.kind) {
    case "total": {
      const parts = cfg.limit ? [`of ${plain(cfg.limit)}`] : [];
      if (cfg.period && cfg.period !== "today") parts.push(`${daysLeft(today, data.range)} days left`);
      return { value: data.value, ...(cfg.limit && parts.length ? { caption: parts.join(" · ") } : {}) };
    }
    case "daily_bars": {
      const by = cfg.aggregate === "count" ? "count" : "value";
      const value = lastDays(today, 1, data.days, by)[0].value;
      return { value, ...(cfg.limit ? { caption: `${plain(dailyLimit(cfg.limit, today))}/day` } : {}) };
    }
    case "group_share":
      return { value: data.total };
    case "open_items":
    case "item_board": {
      const { overdue } = openItems(data.items, today);
      return { value: openLeft(data), ...(overdue > 0 ? { caption: `${overdue} overdue` } : {}) };
    }
    case "week_bars":
      return { value: weekTotal(weekDays(today, data.days, cfg.aggregate === "count" ? "count" : "value")) };
    case "week_days": {
      const value = weekDaysDone(today, data.days);
      return { value, ...(cfg.goal ? { caption: `of ${plain(cfg.goal)}` } : {}) };
    }
    case "heatmap":
      // The weeks the card is titled by (the page's, else Home's): the same Monday-aligned window the phone draws and
      // trends over (windowTrendTotals), not the 52 weeks the data holds.
      return { value: windowTrendTotals(data.days, today, heatmapWeeks(cfg)).current };
    case "entries":
    case "top_values":
      return { value: null };
  }
}

/** The weeks a heatmap widget spans: its page's, else its Home's, else its kind's page default. */
export function heatmapWeeks(cfg: WidgetConfig): number {
  return surfaceOf(cfg, "page")?.weeks ?? surfaceOf(cfg, "home")?.weeks ?? 12;
}

/**
 * What an empty card says: a to-do list whose table has to-dos but none open says "All done" (data.any), anything
 * else "Nothing yet".
 */
export function emptyText(data: WidgetData): string {
  return (data.kind === "open_items" || data.kind === "item_board") && data.any ? "All done" : "Nothing yet";
}

/**
 * What an empty segment of a to-do board says: Today and Upcoming as an empty card does (emptyText: "All done" once the
 * table has any to-do), Done "Nothing yet" (none finished yet is not all done).
 */
export function boardEmptyText(data: WidgetData, segment: "today" | "upcoming" | "done"): string {
  return segment === "done" ? "Nothing yet" : emptyText(data);
}

/**
 * Whether the card has nothing to draw: "Nothing yet" instead of bars, cells or rows. A threshold figure (total,
 * week_days) still shows its real 0 beside it; this says only that its visual has nothing behind it.
 */
export function widgetIsEmpty(cfg: WidgetConfig, data: WidgetData, today?: string): boolean {
  switch (data.kind) {
    case "total":
      return data.count === 0;
    case "daily_bars":
    case "week_bars":
    case "heatmap": {
      // Within the weeks the card spans, given today (the phone draws those): any day with an entry, minutes or not.
      const shown = today ? heatWeeks(today, heatmapWeeks(cfg), data.days).columns.flat() : data.days;
      return !shown.some((d) => d.count > 0 || d.value !== 0);
    }
    case "week_days":
      return data.streak.lastDay === null && !data.days.some((d) => d.count > 0);
    case "group_share":
      return !data.groups.some((g) => g.value > 0);
    case "entries":
      return data.rows.length === 0;
    case "open_items":
      return !data.items.some((i) => !i.done);
    case "item_board":
      return data.items.length === 0;
    case "top_values":
      return data.tops.length === 0;
  }
}
