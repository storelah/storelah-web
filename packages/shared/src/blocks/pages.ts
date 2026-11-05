/**
 * A `blocks` card's pages and periods (docs/architecture/template-foundation.md section 3, "The data route"), worked
 * out the same way by the server and by a template preview:
 *
 *  - pageWindow: the keys a card's pager may show, in its unit. A key is absolute: a pay-month index (0 the first),
 *    `YYYY-MM`, or the week's Monday, so a page keeps its key at midnight on payday.
 *  - pageOf: what a page is: its key, its first and last day and its name.
 *  - readRange: the days a read covers, as a half-open DayRange, from its period and the page it is read for.
 *  - wireToday, wirePayMonth: an engine group's values as they go out, with money in ringgit.
 */
import { addDays, dayMonth, monthName, type Ymd } from "../money/ymd";
import { currentPm, pmInfo, shownEnd, shownStart, type EngineState } from "../money/calendar";
import type { PayMonthValues, TodayValues } from "../money/values";
import { periodRange, type DayRange } from "../records/shape";
import { DAY_VALUES, ENGINE_GROUPS, type PageBy, type ValueKind } from "./catalogue";

export type PageKey = number | string;
export type PageInfo = { key: PageKey; from: Ymd; to: Ymd; name: string };
export type PageWindow = { first: PageKey; current: PageKey; last: PageKey };
export type PagesConfig = { by: PageBy; from: "first" | "current" | number; to: "first" | "current" | number };
export type ReadPeriod = { by: "calendar" | "payMonth"; preset?: "today" | "week" | "month" | "year"; offset?: number | "page"; field?: string; toDate?: boolean; upTo?: boolean };

const monday = (day: Ymd): Ymd => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
const monthKey = (day: Ymd): string => day.slice(0, 7);
function shiftMonth(key: string, n: number): string {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
const monthsBetween = (a: string, b: string): number => {
  const [ya, ma] = a.split("-").map(Number);
  const [yb, mb] = b.split("-").map(Number);
  return (yb - ya) * 12 + (mb - ma);
};

/** The current page's key. A pay month needs the engine's state. */
export function currentKey(by: PageBy, today: Ymd, state?: EngineState | null): PageKey {
  if (by === "payMonth") {
    if (!state) throw new Error("Pay months need the engine's state");
    return currentPm(state, today);
  }
  return by === "month" ? monthKey(today) : monday(today);
}

/** The key `n` pages from `key`. */
export function shiftKey(by: PageBy, key: PageKey, n: number): PageKey {
  if (by === "payMonth") return Math.max(0, Number(key) + n);
  return by === "month" ? shiftMonth(String(key), n) : addDays(String(key), 7 * n);
}

/** How many pages `b` is after `a`. */
export function pagesBetween(by: PageBy, a: PageKey, b: PageKey): number {
  if (by === "payMonth") return Number(b) - Number(a);
  if (by === "month") return monthsBetween(String(a), String(b));
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / (7 * 86_400_000));
}

/** The keys a pager may show. `"first"` is pay month 0, the first there is; elsewhere it is the current page. */
export function pageWindow(pages: PagesConfig, today: Ymd, state?: EngineState | null): PageWindow {
  const current = currentKey(pages.by, today, state);
  const end = (at: PagesConfig["from"]): PageKey => (at === "current" ? current : at === "first" ? (pages.by === "payMonth" ? 0 : current) : shiftKey(pages.by, current, at));
  let first = end(pages.from);
  let last = end(pages.to);
  if (pagesBetween(pages.by, first, current) < 0) first = current;
  if (pagesBetween(pages.by, current, last) < 0) last = current;
  return { first, current, last };
}

/** Whether a key is a page of the window. */
export function inWindow(by: PageBy, w: PageWindow, key: PageKey): boolean {
  return pagesBetween(by, w.first, key) >= 0 && pagesBetween(by, key, w.last) >= 0;
}

/** A key as a request spells it (`?page=7`, `?page=2026-11`), or null when it isn't one of this unit's keys. */
export function parseKey(by: PageBy, raw: string): PageKey | null {
  if (by === "payMonth") return /^\d{1,4}$/.test(raw) ? Number(raw) : null;
  if (by === "month") return /^\d{4}-(0[1-9]|1[0-2])$/.test(raw) ? raw : null;
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) && monday(raw) === raw ? raw : null;
}

/** The current page and its neighbours in the window, in order: what a pager needs to follow the finger. */
export function aroundCurrent(by: PageBy, w: PageWindow): PageKey[] {
  return [-1, 0, 1].map((n) => shiftKey(by, w.current, n)).filter((k, i, all) => inWindow(by, w, k) && all.indexOf(k) === i);
}

/** What a page is. */
export function pageOf(by: PageBy, key: PageKey, state?: EngineState | null): PageInfo {
  if (by === "payMonth") {
    if (!state) throw new Error("Pay months need the engine's state");
    const info = pmInfo(state, Number(key));
    return { key: info.key, from: info.from, to: info.to, name: info.name };
  }
  if (by === "month") {
    const from = `${key}-01`;
    return { key, from, to: addDays(`${shiftMonth(String(key), 1)}-01`, -1), name: monthName(from) };
  }
  return { key, from: String(key), to: addDays(String(key), 6), name: `Week of ${dayMonth(String(key))}` };
}

/**
 * The days a read covers (half-open), or null for all of them. `upTo` drops the start, so it reads everything dated by
 * the period's end. `toDate` stops at the same point in the period as today is in the current one.
 */
export function readRange(period: ReadPeriod | undefined, today: Ymd, page?: PageInfo | null, state?: EngineState | null): { from: Ymd | null; to: Ymd } | null {
  if (!period) return null;
  let range: DayRange;
  let current: DayRange;
  if (period.by === "payMonth") {
    if (!state) throw new Error("Pay months need the engine's state");
    const now = currentPm(state, today);
    current = { from: shownStart(state, now), to: addDays(shownEnd(state, now), 1) };
    if (period.offset === "page") {
      if (!page) throw new Error("A page read needs its page");
      range = { from: page.from, to: addDays(page.to, 1) };
    } else {
      const pm = Math.max(0, now + (period.offset ?? 0));
      range = { from: shownStart(state, pm), to: addDays(shownEnd(state, pm), 1) };
    }
  } else {
    const preset = period.preset ?? "month";
    current = periodRange(preset, 0, today)!;
    if (period.offset === "page") {
      if (!page) throw new Error("A page read needs its page");
      range = { from: page.from, to: addDays(page.to, 1) };
    } else range = periodRange(preset, period.offset ?? 0, today)!;
  }
  if (period.toDate) {
    const elapsed = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${current.from}T00:00:00Z`)) / 86_400_000) + 1;
    const to = addDays(range.from, elapsed);
    range = { from: range.from, to: to < range.to ? to : range.to };
  }
  return period.upTo ? { from: null, to: range.to } : range;
}

// ---- engine values on the wire -------------------------------------------------------------------------------------------

const ringgit = (sen: unknown) => (typeof sen === "number" ? Math.round(sen) / 100 : sen);

/** Values of a kind map, with money turned into ringgit. */
function wire(values: Record<string, unknown>, kinds: Record<string, ValueKind>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(kinds).map(([k, kind]) => [k, kind === "money" ? ringgit(values[k]) : values[k]]));
}

/** `money.today`, as it goes out. */
export const wireToday = (t: TodayValues): Record<string, unknown> => wire(t, ENGINE_GROUPS["money.today"].values);

/** `money.payMonth`, as it goes out: each day's amounts and its items' amounts in ringgit too. */
export function wirePayMonth(p: PayMonthValues): Record<string, unknown> {
  const out = wire(p, ENGINE_GROUPS["money.payMonth"].values);
  out.days = p.days.map((d) => ({ ...wire(d, DAY_VALUES), items: d.items.map((i) => ({ ...i, amount: ringgit(i.amount) })) }));
  return out;
}
