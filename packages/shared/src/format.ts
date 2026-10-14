/**
 * Display formatting shared by the web (server and client components) and the Expo app. Aggregation itself runs in
 * SQL (src/lib/records.ts). Every Intl formatter is built once, at module scope (Hermes allocates them slowly), by
 * makeFormat, which falls back to hand-written text where an engine lacks `formatToParts` or compact notation.
 */
import type { FieldLike } from "./domain/dto";

/** The one time zone the product runs in for now. Also hard-coded in the SQL function record_ts(). */
export const APP_TZ = "Asia/Kuala_Lumpur";
/** APP_TZ's offset from UTC in minutes (no daylight saving since 1982): the fallback when Intl cannot apply the zone. */
const APP_TZ_OFFSET_MIN = 8 * 60;

/** The part of Intl this module uses; tests pass a stub. */
export type IntlLike = Pick<typeof Intl, "DateTimeFormat" | "NumberFormat">;
type NumberOpts = { currency?: string; compact?: boolean };
type DateParts = { year: number; month: number; day: number; hour: number; minute: number };

const attempt = <T>(make: () => T): T | null => {
  try {
    return make();
  } catch {
    return null;
  }
};

/** Hand-written number text for an engine whose NumberFormat throws: "RM 1,234.50", "1.2K", "-1,234.57". */
function plainNumber(value: number, { currency, compact }: NumberOpts): string {
  const abs = Math.abs(value);
  const [div, suffix] = compact ? (abs >= 1e9 ? [1e9, "B"] : abs >= 1e6 ? [1e6, "M"] : [1e3, "K"]) : [1, ""];
  const [int, frac] = (abs / div).toFixed(compact ? 1 : 2).split(".");
  const fraction = currency && !compact ? `.${frac}` : Number(frac) ? `.${frac.replace(/0+$/, "")}` : "";
  const prefix = currency ? `${currency === "MYR" ? "RM" : currency} ` : "";
  return `${value < 0 ? "-" : ""}${prefix}${int.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${fraction}${suffix}`;
}

/**
 * The two Intl jobs this module has, with their formatters built once for `intl`: a moment's date and time in APP_TZ as
 * numbers (from the fixed offset when `formatToParts` is missing), and number text (cached per currency and notation;
 * hand-written when NumberFormat throws or ignores compact notation). Exported so tests can inject a stub.
 */
export function makeFormat(intl: IntlLike = Intl) {
  const clock = attempt(() => {
    const f = new intl.DateTimeFormat("en-US", { timeZone: APP_TZ, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });
    return typeof f.formatToParts === "function" && f.formatToParts(new Date(0)).length > 0 ? f : null;
  });
  const dateParts = (d: Date): DateParts => {
    if (clock) {
      const p = Object.fromEntries(clock.formatToParts(d).map((x) => [x.type, x.value]));
      return { year: Number(p.year), month: Number(p.month), day: Number(p.day), hour: Number(p.hour) % 24, minute: Number(p.minute) };
    }
    const z = new Date(d.getTime() + APP_TZ_OFFSET_MIN * 60_000);
    return { year: z.getUTCFullYear(), month: z.getUTCMonth() + 1, day: z.getUTCDate(), hour: z.getUTCHours(), minute: z.getUTCMinutes() };
  };
  const numbers = new Map<string, Intl.NumberFormat | null>();
  const number = (value: number, o: NumberOpts): string => {
    const key = `${o.currency ?? ""}|${o.compact ? 1 : 0}`;
    if (!numbers.has(key)) {
      const f = attempt(
        () =>
          new intl.NumberFormat("en-MY", {
            ...(o.currency ? { style: "currency", currency: o.currency } : {}),
            ...(o.compact ? { notation: "compact", maximumFractionDigits: 1 } : o.currency ? {} : { maximumFractionDigits: 2 }),
          }),
      );
      // An engine that ignores compact notation prints the full "1,234" (currency codes like KRW carry K/M/B letters).
      numbers.set(key, f && o.compact && /1\D?234/.test(f.format(1234)) ? null : f);
    }
    return numbers.get(key)?.format(value) ?? plainNumber(value, o);
  };
  return { dateParts, number };
}

const { dateParts, number } = makeFormat();
const pad2 = (n: number) => String(n).padStart(2, "0");

/** Today's date in the app time zone, as YYYY-MM-DD. */
export function localToday(): string {
  const p = dateParts(new Date());
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** A YYYY-MM-DD day moved by `n` days (negative goes back). Calendar arithmetic only, no time zone involved. */
export function addLocalDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Short month names, January first. */
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * "2 Oct 2026, 4:41 am" in the app time zone, assembled by hand from numeric parts.
 * Never use Intl's own date-time text in a component that renders on both sides: Node
 * writes "2 Oct 2026, 4:41 am" where Safari writes "2 Oct 2026 at 4:41 AM", and that
 * difference fails hydration.
 */
export function formatDateTime(value: Date | string, withYear = true): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const p = dateParts(d);
  return `${p.day} ${MONTHS[p.month - 1]}${withYear ? ` ${p.year}` : ""}, ${p.hour % 12 || 12}:${pad2(p.minute)} ${p.hour < 12 ? "am" : "pm"}`;
}

/** "3 min ago", "5 h ago", "12 d ago", then the date. Computed from `now` so server and client agree when passed one. */
export function ago(iso: string | null, now = Date.now()) {
  if (!iso) return "Never";
  const mins = Math.round((now - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  if (mins < 48 * 60) return `${Math.round(mins / 60)} h ago`;
  if (mins < 30 * 24 * 60) return `${Math.round(mins / 1440)} d ago`;
  return formatDateTime(iso).split(",")[0];
}

/** Short weekday names, Sunday first (the order of `Date.getUTCDay`). */
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Chart categories that are all calendar days (YYYY-MM-DD) as days: `short` for the axis, the weekday ("Mon") when they
 * fall within one week and "5 Oct" otherwise (with the year when they cross one); `full` for the tooltip ("Sat, 10 Oct").
 * Null when any label is not a day, so other categories stay as they are. Built from the date's own numbers, never
 * Intl's text, so the server and every browser write the same words.
 */
export function dayLabels(labels: string[]): { short: string; full: string }[] | null {
  if (labels.length === 0) return null;
  const days = labels.map((l) => ISO_DAY.exec(l));
  if (days.some((m) => !m)) return null;
  const dates = days.map((m) => new Date(Date.UTC(Number(m![1]), Number(m![2]) - 1, Number(m![3]))));
  const times = dates.map((d) => d.getTime());
  const oneWeek = Math.max(...times) - Math.min(...times) <= 6 * 86_400_000;
  const oneYear = new Set(dates.map((d) => d.getUTCFullYear())).size === 1;
  return dates.map((d) => {
    const day = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${oneYear ? "" : ` ${d.getUTCFullYear()}`}`;
    const weekday = WEEKDAYS[d.getUTCDay()];
    return { short: oneWeek ? weekday : day, full: `${weekday}, ${day}` };
  });
}

export function formatValue(value: unknown, field?: Pick<FieldLike, "type" | "options">): string {
  if (value == null || value === "") return "";
  if (!field) return String(value);
  switch (field.type) {
    case "currency":
      return number(Number(value), { currency: field.options.currency ?? "MYR" });
    case "number":
      return `${value}${field.options.unit ? ` ${field.options.unit}` : ""}`;
    case "boolean":
      return value ? "Yes" : "No";
    case "select":
      return field.options.choices?.find((c) => c.value === value)?.label ?? String(value);
    case "datetime":
      return formatDateTime(String(value));
    default:
      return String(value);
  }
}

/** Numbers at or above this size are shortened in components (1.2K, 3.4M); the exact figure stays a hover or tap away. */
export const SHORT_FROM = 1000;

/**
 * A number for a component: shortened with K, M or B from SHORT_FROM up, so long figures never overflow a tile, and the
 * full figure for the tooltip. `currency` adds the currency; `unit` follows the number. Below SHORT_FROM both are the same.
 */
export function shortNumber(value: number, { currency, unit }: { currency?: string; unit?: string } = {}): { short: string; full: string } {
  const big = Math.abs(value) >= SHORT_FROM;
  const fmt = (compact: boolean) => number(value, { currency, compact });
  const withUnit = (s: string) => (unit ? `${s} ${unit}` : s);
  const full = withUnit(fmt(false));
  return { short: big ? withUnit(fmt(true)) : full, full };
}

/** formatValue for a component: number and currency fields shortened (shortNumber), every other type as formatValue. */
export function shortValue(value: unknown, field?: Pick<FieldLike, "type" | "options">): { short: string; full: string } {
  const n = Number(value);
  if (field && (field.type === "number" || field.type === "currency") && value != null && value !== "" && Number.isFinite(n)) {
    return shortNumber(n, field.type === "currency" ? { currency: field.options.currency ?? "MYR" } : { unit: field.options.unit });
  }
  const s = formatValue(value, field);
  return { short: s, full: s };
}
