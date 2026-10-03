/** Display formatting shared by server and client components. Aggregation itself runs in SQL (src/lib/records.ts). */
import type { Field } from "@/lib/db/schema";

/** The one time zone the product runs in for now. Also hard-coded in the SQL function record_ts(). */
export const APP_TZ = "Asia/Kuala_Lumpur";

/** Today's date in the app time zone, as YYYY-MM-DD. */
export function localToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: APP_TZ }).format(new Date());
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const clock = new Intl.DateTimeFormat("en-US", { timeZone: APP_TZ, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });

/**
 * "2 Oct 2026, 4:41 am" in the app time zone, assembled by hand from numeric parts.
 * Never use Intl's own date-time text in a component that renders on both sides: Node
 * writes "2 Oct 2026, 4:41 am" where Safari writes "2 Oct 2026 at 4:41 AM", and that
 * difference fails hydration.
 */
export function formatDateTime(value: Date | string, withYear = true): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const p = Object.fromEntries(clock.formatToParts(d).map((x) => [x.type, x.value]));
  const hour = Number(p.hour) % 24;
  return `${Number(p.day)} ${MONTHS[Number(p.month) - 1]}${withYear ? ` ${p.year}` : ""}, ${hour % 12 || 12}:${p.minute.padStart(2, "0")} ${hour < 12 ? "am" : "pm"}`;
}

export function formatValue(value: unknown, field?: Pick<Field, "type" | "options">): string {
  if (value == null || value === "") return "";
  if (!field) return String(value);
  switch (field.type) {
    case "currency":
      return new Intl.NumberFormat("en-MY", { style: "currency", currency: field.options.currency ?? "MYR" }).format(Number(value));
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
  const fmt = (compact: boolean) =>
    new Intl.NumberFormat("en-MY", {
      ...(currency ? { style: "currency", currency } : {}),
      ...(compact ? { notation: "compact", maximumFractionDigits: 1 } : currency ? {} : { maximumFractionDigits: 2 }),
    }).format(value);
  const withUnit = (s: string) => (unit ? `${s} ${unit}` : s);
  const full = withUnit(fmt(false));
  return { short: big ? withUnit(fmt(true)) : full, full };
}

/** formatValue for a component: number and currency fields shortened (shortNumber), every other type as formatValue. */
export function shortValue(value: unknown, field?: Pick<Field, "type" | "options">): { short: string; full: string } {
  const n = Number(value);
  if (field && (field.type === "number" || field.type === "currency") && value != null && value !== "" && Number.isFinite(n)) {
    return shortNumber(n, field.type === "currency" ? { currency: field.options.currency ?? "MYR" } : { unit: field.options.unit });
  }
  const s = formatValue(value, field);
  return { short: s, full: s };
}
