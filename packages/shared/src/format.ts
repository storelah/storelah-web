/**
 * Display formatting shared by the web (server and client components) and the Expo app. Aggregation itself runs in
 * SQL (src/lib/records.ts). Every Intl formatter is built once (Hermes allocates them slowly): number formats by
 * makeFormat, which falls back to hand-written text where an engine lacks compact notation, and the APP_TZ date and
 * time by the shared clock (clock.ts), which falls back to the zone's fixed offset where an engine lacks
 * `formatToParts`.
 */
import { addDays, APP_TZ, makeClock, wallTime as zoneWallTime, type WallTime } from "./clock";
import type { FieldLike } from "./domain/dto";
import { locationText } from "./location";
import { currencyOf, isCurrencyCode, moneyNumber } from "./money/currency";

/** The one time zone the product runs in for now (kept with the clock that reads it). */
export { APP_TZ };

/** The part of Intl this module uses; tests pass a stub. */
export type IntlLike = Pick<typeof Intl, "DateTimeFormat" | "NumberFormat">;
type NumberOpts = { currency?: string; compact?: boolean };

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
  const [div, suffix] = compact ? (abs >= 1e9 ? [1e9, "B"] : abs >= 1e6 ? [1e6, "M"] : abs >= 1e3 ? [1e3, "K"] : [1, ""]) : [1, ""];
  const [int, frac] = (abs / div).toFixed(compact ? 1 : 2).split(".");
  const fraction = currency && !compact ? `.${frac}` : Number(frac) ? `.${frac.replace(/0+$/, "")}` : "";
  const prefix = currency ? `${currency === "MYR" ? "RM" : currency} ` : "";
  return `${value < 0 ? "-" : ""}${prefix}${int.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${fraction}${suffix}`;
}

/**
 * The two Intl jobs this module has, with their formatters built once for `intl`: a moment's date and time in APP_TZ as
 * numbers (the shared clock's, from the fixed offset when `formatToParts` is missing), and number text (cached per
 * currency and notation; hand-written when NumberFormat throws or ignores compact notation). Exported so tests can
 * inject a stub.
 */
export function makeFormat(intl: IntlLike = Intl) {
  const { wallTime } = makeClock(intl);
  const dateParts = (d: Date): WallTime => wallTime(d, APP_TZ);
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

const { dateParts, number: intlNumber } = makeFormat();
const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * Number text, with an amount in one of setup's currencies (`money/currency.ts`) written by its prefix, as every other
 * amount on the phone: "RM 1,234.50", "S$1.2K", its "-" first as Intl writes it. Any other currency keeps Intl's words.
 * A prefix's space is a no-break one, as Intl's was, so a field's amount never breaks after "RM".
 */
const number = (value: number, o: NumberOpts): string => {
  if (!o.currency || !isCurrencyCode(o.currency)) return intlNumber(value, o);
  const sign = value < 0 ? "-" : "";
  const prefix = currencyOf(o.currency).prefix.replace(" ", "\u00a0");
  const amount = o.compact ? intlNumber(Math.abs(value), { compact: true }) : moneyNumber(Math.abs(value), "cents");
  return `${sign}${prefix}${amount}`;
};

/** Today's date in the app time zone, as YYYY-MM-DD. */
export function localToday(): string {
  const p = dateParts(new Date());
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** A YYYY-MM-DD day moved by `n` days (negative goes back). Calendar arithmetic only, no time zone involved. */
export const addLocalDays: (day: string, n: number) => string = addDays;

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

/**
 * A calendar day (YYYY-MM-DD, or an ISO string that starts with one) as "13 Nov 2026", or "13 Nov" without the year.
 * Calendar only, no time zone: a date field holds a day, not a moment. Anything that is not a day is returned as it is.
 */
export function formatDate(value: string, withYear = true): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
  return m && month ? `${Number(m[3])} ${month}${withYear ? ` ${m[1]}` : ""}` : value;
}

/**
 * A wall-clock time kept as 24-hour "HH:MM" text (a to-do's), as the prototype says it (`poc.html` tdTime): "8 pm",
 * "3.30 pm", "12 am". Anything else is no time, "" (round 93): a row an older build saved with one that can't be on a
 * clock ("06:86") shows its day alone, never the raw text.
 */
export function clockTime(value: string): string {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!m) return "";
  const h = Number(m[1]);
  return `${h % 12 || 12}${m[2] === "00" ? "" : `.${m[2]}`} ${h < 12 ? "am" : "pm"}`;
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

/** How far ahead of `now` a time can be and still read "Just now" (`relativeTime`): five minutes of clock drift. */
export const JUST_NOW_AHEAD_MS = 5 * 60_000;

/** `relativeTime`'s options: the zone whose calendar "Yesterday" and the weekday are read in (APP_TZ when left out). */
export type RelativeTimeOptions = { timeZone?: string };

/**
 * A time the person can't change (Added, Last edited, Saved, a notification's), said relative to `now` (R44 §3):
 * "Just now", "5 min ago", "2 hours ago" while it's still the same day, "Yesterday, 8:17 pm", "Fri, 8:17 pm" within 6
 * days, then "13 Nov, 8:17 pm", with the year only when it isn't this year ("13 Nov 2025, 8:17 pm"). A time up to
 * `JUST_NOW_AHEAD_MS` ahead of `now` is "Just now" too: a server's timestamp read right after a save, or a phone clock
 * running a little slow. One further ahead, later today, is "Today, 8:17 pm". Editable dates keep their plain form
 * (`formatDate`, `formatDateTime`). Anything that isn't a time is returned as it is.
 */
export function relativeTime(
  at: Date | string | number,
  now: Date | string | number = Date.now(),
  opts: RelativeTimeOptions = {},
): string {
  const a = new Date(at);
  const n = new Date(now);
  if (Number.isNaN(a.getTime())) return String(at);
  if (Number.isNaN(n.getTime())) return formatDateTime(a);
  const zone = opts.timeZone ?? APP_TZ;
  const wa = zoneWallTime(a, zone);
  const wn = zoneWallTime(n, zone);
  const dayNo = (w: WallTime) => Math.round(Date.UTC(w.year, w.month - 1, w.day) / 86_400_000);
  const days = dayNo(wn) - dayNo(wa);
  const behind = n.getTime() - a.getTime();
  const mins = Math.floor(behind / 60_000);
  const time = `${wa.hour % 12 || 12}:${pad2(wa.minute)} ${wa.hour < 12 ? "am" : "pm"}`;
  if (behind < 60_000 && behind >= -JUST_NOW_AHEAD_MS) return "Just now";
  if (days === 0 && mins > 0) {
    if (mins < 60) return `${mins} min ago`;
    const hours = Math.floor(mins / 60);
    return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  }
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  if (days > 1 && days <= 6)
    return `${WEEKDAYS[new Date(Date.UTC(wa.year, wa.month - 1, wa.day)).getUTCDay()]}, ${time}`;
  return `${wa.day} ${MONTHS[wa.month - 1]}${wa.year === wn.year ? "" : ` ${wa.year}`}, ${time}`;
}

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
    case "date":
      return formatDate(String(value));
    case "datetime":
      return formatDateTime(String(value));
    case "location":
      return locationText(value);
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

/**
 * `value` rounded for a compact figure: to a whole number below 1,000 (no cents), then to two significant figures
 * within its K, M or B group (1,234 -> 1,200; 12,345 -> 12,000; 123,456 -> 123,000).
 */
export function compactRound(value: number): number {
  const abs = Math.abs(value);
  if (abs < SHORT_FROM) return Math.round(value);
  const group = 10 ** (3 * Math.floor(Math.log10(abs) / 3));
  const step = abs / group >= 10 ? group : group / 10;
  return Math.round(value / step) * step;
}

/**
 * A figure for a tight spot (a donut's centre): always compact and never with cents, "RM 809", "RM 1.2K", "RM 12K",
 * "3.4K kg". The exact figure belongs in a tooltip or legend.
 */
export function compactNumber(value: number, { currency, unit }: { currency?: string; unit?: string } = {}): string {
  const s = number(compactRound(value), { currency, compact: true });
  return unit ? `${s} ${unit}` : s;
}

/** compactNumber for a component's field: currency with its currency, a number with its unit. */
export function compactValue(value: number, field?: Pick<FieldLike, "type" | "options">): string {
  if (field?.type === "currency") return compactNumber(value, { currency: field.options.currency ?? "MYR" });
  return compactNumber(value, field?.type === "number" ? { unit: field.options.unit } : {});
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
