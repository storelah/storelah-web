/**
 * The app's currency, picked on Expenses' salary step (`poc.html` v88 round 64, CURS; the founder's decision of 30 Nov:
 * Malaysian ringgit unless another is picked). Only the words change: amounts are never converted, and numbers keep the
 * "en" grouping. Every amount the phone writes goes through `moneyText`. Pure, and the currency always travels with the
 * call, never in module state, because the server writes for many people at once.
 */

/** The currencies setup offers, in the board's order. */
export const CURRENCY_CODES = ["MYR", "SGD", "USD", "IDR", "THB", "PHP"] as const;
export type CurrencyCode = (typeof CURRENCY_CODES)[number];

export type Currency = {
  code: CurrencyCode;
  /** What an amount field's prefix shows: "RM", "S$". */
  symbol: string;
  /** "Malaysian ringgit". */
  name: string;
  /** How a field's name says it: "Salary in ringgit", "Salary in Singapore dollars". */
  unit: string;
  /** What goes before a written amount: "RM " (with its space), "S$". */
  prefix: string;
};

export const CURRENCIES: readonly Currency[] = [
  { code: "MYR", symbol: "RM", name: "Malaysian ringgit", unit: "ringgit", prefix: "RM " },
  { code: "SGD", symbol: "S$", name: "Singapore dollar", unit: "Singapore dollars", prefix: "S$" },
  { code: "USD", symbol: "$", name: "US dollar", unit: "US dollars", prefix: "$" },
  { code: "IDR", symbol: "Rp", name: "Indonesian rupiah", unit: "rupiah", prefix: "Rp " },
  { code: "THB", symbol: "฿", name: "Thai baht", unit: "baht", prefix: "฿" },
  { code: "PHP", symbol: "₱", name: "Philippine peso", unit: "pesos", prefix: "₱" },
];

export const DEFAULT_CURRENCY: CurrencyCode = "MYR";

/** Whether `code` is one setup offers. */
export const isCurrencyCode = (code: unknown): code is CurrencyCode =>
  typeof code === "string" && (CURRENCY_CODES as readonly string[]).includes(code);

/** A currency by its code; any other or missing code is Malaysian ringgit. */
export function currencyOf(code?: string | null): Currency {
  return CURRENCIES.find((c) => c.code === code) ?? CURRENCIES[0];
}

/** "RM · Malaysian ringgit": the currency as setup's row and Settings name it. */
export const currencyLine = (code?: string | null): string => {
  const c = currencyOf(code);
  return `${c.symbol} · ${c.name}`;
};

/**
 * How an amount is written (`poc.html` rm, rm2, rmShort): `whole` rounds to the unit ("1,234"), `cents` keeps two
 * places ("1,234.50"), `short` is whole when within 0.005 of a whole amount, else cents.
 */
export type MoneyStyle = "whole" | "cents" | "short";

const whole = (n: number) => Math.round(n).toLocaleString("en");
const cents = (n: number) => n.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** An amount's number in a style, without its currency. A negative keeps its "-", as toLocaleString writes it. */
export function moneyNumber(amount: number, style: MoneyStyle = "whole"): string {
  if (style === "cents") return cents(amount);
  if (style === "short") return Math.abs(amount - Math.round(amount)) < 0.005 ? whole(amount) : cents(amount);
  return whole(amount);
}

export type MoneyOptions = { currency?: string | null; style?: MoneyStyle };

/**
 * An amount in major units (ringgit, dollars) with its currency's prefix: "RM 12", "S$12", "$12.50", "Rp 1,200". The
 * sign stays where the number writes it ("RM -5"); a caller that writes "−RM 5" passes the amount's size and adds its own.
 */
export function moneyText(amount: number, { currency, style = "whole" }: MoneyOptions = {}): string {
  return `${currencyOf(currency).prefix}${moneyNumber(amount, style)}`;
}

/** moneyText for an amount in the engine's minor units (sen, cents). */
export const senText = (sen: number, options: MoneyOptions = {}): string => moneyText(sen / 100, options);

/**
 * The money engine's two ways of writing its amounts in minor units, in a currency: `exact` keeps the cents when there
 * are some ("RM 180.50", as values.ts rmExact), `whole` rounds ("RM 3,300", as values.ts rm).
 */
export const senWriters = (currency?: string | null) => ({
  exact: (sen: number) => senText(sen, { currency, style: "short" }),
  whole: (sen: number) => senText(sen, { currency, style: "whole" }),
});

/** Any currency's prefix, as a regular expression's source: "RM ", "S$", "$", "Rp ", "฿", "₱". */
export const PREFIX_PATTERN = `(?:${CURRENCIES.map((c) => c.prefix.replace(/[$.*+?^()|[\]\\{}]/g, "\\$&")).join("|")})`;

/** Any written amount, as a regular expression's source: one of the prefixes, then the number, a "-" or "−" before either. */
export const AMOUNT_PATTERN = `[-−]?${PREFIX_PATTERN}-?[\\d,.]+`;

const WITH_CENTS = new RegExp(`^([-−]?${PREFIX_PATTERN}-?[\\d,]+)\\.\\d+$`);

/** A written amount without its cents, as a poster shows it (the board's Math.floor): "RM 12.40" reads "RM 12", "S$12.99" "S$12". */
export const wholeAmount = (written: string): string => written.replace(WITH_CENTS, "$1");
