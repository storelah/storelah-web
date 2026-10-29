/**
 * Formatting shared by the admin users list and detail pages. Model calls cost fractions of a cent, so money keeps
 * up to four decimals below one unit instead of rounding everything to 0.00.
 */
export { ago } from "@/lib/format";

export function money(value: number, currency = "USD") {
  const digits = value !== 0 && Math.abs(value) < 1 ? 4 : 2;
  return new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: digits }).format(value);
}

export function count(value: number) {
  return new Intl.NumberFormat("en-US", { notation: value >= 10_000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(value);
}

/** A share from 0 to 1 as a whole percent, or one decimal under 10% ("4.2%"). */
export function percent(share: number) {
  return new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: share < 0.1 ? 1 : 0 }).format(share);
}

export function initial(name: string, email: string) {
  return (name.trim() || email).slice(0, 1).toUpperCase();
}

/** The server's clock for one render, passed to client components so relative times match on hydration. */
export function renderTime() {
  return Date.now();
}
