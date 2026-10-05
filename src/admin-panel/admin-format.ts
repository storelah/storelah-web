/**
 * Formatting shared by the admin users list and detail pages. Model calls cost fractions of a cent, so money keeps
 * up to four decimals below one unit instead of rounding everything to 0.00.
 */
import { formatDateTime } from "@/lib/format";

export function money(value: number, currency = "USD") {
  const digits = value !== 0 && Math.abs(value) < 1 ? 4 : 2;
  return new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: digits }).format(value);
}

export function count(value: number) {
  return new Intl.NumberFormat("en-US", { notation: value >= 10_000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(value);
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

export function initial(name: string, email: string) {
  return (name.trim() || email).slice(0, 1).toUpperCase();
}

/** The server's clock for one render, passed to client components so relative times match on hydration. */
export function renderTime() {
  return Date.now();
}
