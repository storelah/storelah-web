/**
 * Bindings for `blocks` cards (docs/architecture/template-foundation.md section 2, "Bindings"): what a reference reads,
 * how text with holes is filled, whether a condition holds, and how a figure is shown. Pure, so the server, web and
 * the phone all bind a card the same way.
 *
 *  - A reference: `$now.left`, `$page.days`, `$read.cats`, `$read.cats.count`, `$state.dayPick`, `$item.date`.
 *  - Text with holes: `{now.limit|rmShort}`, and `**` for bold. A hole with no format shows its value as it is.
 *  - A condition: a reference, `{ not }`, `{ all }`, or `{ value, op, than }`.
 *  - A value: a reference, a number, or one arithmetic step `{ op, a, b }` (division by zero gives 0).
 *
 * Money arrives in major units (the server converts the engine's sen), and each money format writes its app's currency
 * (`../money/currency.ts`), which a scope carries as `currency`: Malaysian ringgit when it has none.
 */
import { moneyText } from "../money/currency";
import { dayMonth, dayWord, monthName, monthShort } from "../money/ymd";
import type { Format, Scope } from "./catalogue";
import { SCOPES } from "./catalogue";

/** What a card binds with: its scopes, and the app's currency code (`currency`, reserved: never a scope). */
export type BindScope = Partial<Record<Scope, unknown>> & { currency?: string | null };
export type Ref = { scope: Scope; path: string[] };

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** `$now.left` as its scope and path, or null for a string that isn't a reference. */
export function parseRef(text: string): Ref | null {
  const m = /^\$([a-z]+)((?:\.[A-Za-z][A-Za-z0-9_]*)*)$/.exec(text);
  if (!m || !(SCOPES as readonly string[]).includes(m[1])) return null;
  return { scope: m[1] as Scope, path: m[2] ? m[2].slice(1).split(".") : [] };
}

/** Each `{path|format}` hole in a text, in order. */
export function holesOf(text: string): { path: string; format?: string; raw: string }[] {
  return [...text.matchAll(/\{([a-z]+(?:\.[A-Za-z][A-Za-z0-9_]*)*)(?:\|([A-Za-z0-9]+))?\}/g)].map((m) => ({ path: m[1], format: m[2], raw: m[0] }));
}

/**
 * A read's result as a reference sees it: a value read is its number, a series its points with `.count` and `.sum`,
 * a rows read its rows and a days read its days.
 */
function readValue(read: unknown, pick: string | undefined): unknown {
  if (!isObject(read)) return undefined;
  if (read.kind === "value") return pick ? undefined : read.value;
  if (read.kind === "series") return pick === "count" ? read.count : pick === "sum" ? read.sum : read.points;
  if (read.kind === "rows") return pick ? undefined : read.rows;
  if (read.kind === "days") return pick ? undefined : read.days;
  return undefined;
}

/** What a reference reads in a scope; undefined when it reads nothing. */
export function resolve(ref: string | Ref, scope: BindScope): unknown {
  const r = typeof ref === "string" ? parseRef(ref) : ref;
  if (!r) return undefined;
  if (r.scope === "read") {
    const reads = scope.read;
    return isObject(reads) && r.path[0] ? readValue(reads[r.path[0]], r.path[1]) : undefined;
  }
  let at: unknown = scope[r.scope];
  for (const key of r.path) at = isObject(at) ? at[key] : undefined;
  return at;
}

const OPS: Record<string, (a: number, b: number) => number> = {
  add: (a, b) => a + b,
  sub: (a, b) => a - b,
  mul: (a, b) => a * b,
  div: (a, b) => (b === 0 ? 0 : a / b),
  min: Math.min,
  max: Math.max,
};

const asNumber = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** A value: a reference, a number, or `{ op, a, b }`. Arithmetic over something that isn't a number gives undefined. */
export function valueOf(value: unknown, scope: BindScope): unknown {
  if (typeof value === "number") return value;
  if (typeof value === "string") return resolve(value, scope);
  if (isObject(value) && typeof value.op === "string") {
    const a = asNumber(valueOf(value.a, scope));
    const b = asNumber(valueOf(value.b, scope));
    const op = OPS[value.op];
    return a === undefined || b === undefined || !op ? undefined : op(a, b);
  }
  return undefined;
}

const COMPARE: Record<string, (a: number, b: number) => boolean> = {
  gt: (a, b) => a > b,
  gte: (a, b) => a >= b,
  lt: (a, b) => a < b,
  lte: (a, b) => a <= b,
  eq: (a, b) => a === b,
  neq: (a, b) => a !== b,
};

/** Whether a condition holds. A reference holds when what it reads is truthy (a non-empty list, a date). */
export function holds(cond: unknown, scope: BindScope): boolean {
  if (typeof cond === "string") {
    const v = resolve(cond, scope);
    return Array.isArray(v) ? v.length > 0 : Boolean(v);
  }
  if (!isObject(cond)) return false;
  if ("not" in cond) return !holds(cond.not, scope);
  if (Array.isArray(cond.all)) return cond.all.every((c) => holds(c, scope));
  if (typeof cond.op === "string") {
    const a = asNumber(valueOf(cond.value, scope));
    const b = asNumber(valueOf(cond.than, scope));
    const cmp = COMPARE[cond.op];
    return a !== undefined && b !== undefined && !!cmp && cmp(a, b);
  }
  return false;
}

// ---- formats -----------------------------------------------------------------------------------------------------------

const isYmd = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const whole = (n: number) => Math.round(n).toLocaleString("en");

/**
 * A figure as the prototype shows it (`poc.html` rm, rm2, rmShort), each money format with its currency's prefix ("RM ",
 * "S$": `currency`, Malaysian ringgit when left out). A day reads "25 Oct" (`dayMonth`), "15th November" (`ordinalMonth`)
 * or "25th Oct" (`ordinalShort`).
 */
export function formatValue(value: unknown, format?: Format | string, currency?: string | null): string {
  if (format === "dayMonth" && isYmd(value)) return dayMonth(value);
  if (format === "ordinalMonth" && isYmd(value)) return `${dayWord(Number(value.slice(8, 10)))} ${monthName(value)}`;
  if (format === "ordinalShort" && isYmd(value)) return `${dayWord(Number(value.slice(8, 10)))} ${monthShort(value)}`;
  if (typeof value !== "number" || !Number.isFinite(value)) return value == null ? "" : String(value);
  switch (format) {
    case "rm":
      return moneyText(value, { currency, style: "whole" });
    case "rm2":
      return moneyText(value, { currency, style: "cents" });
    case "rmShort":
      return moneyText(value, { currency, style: "short" });
    case "percent":
      return `${Math.round(value * 100)}%`;
    case "number":
      return whole(value);
    case "days":
      return `${whole(value)} ${Math.round(value) === 1 ? "day" : "days"}`;
    default:
      return String(value);
  }
}

/** A run of words, bold or not. */
export type Segment = { text: string; bold: boolean };

/** Text with its holes filled, split at `**` into plain and bold runs. */
export function fillText(text: string, scope: BindScope): Segment[] {
  const filled = text.replace(/\{([a-z]+(?:\.[A-Za-z][A-Za-z0-9_]*)*)(?:\|([A-Za-z0-9]+))?\}/g, (_, path: string, format?: string) =>
    formatValue(resolve(`$${path}`, scope), format, scope.currency),
  );
  return filled
    .split("**")
    .map((part, i) => ({ text: part, bold: i % 2 === 1 }))
    .filter((s) => s.text.length > 0);
}

/** Text with its holes filled, as one plain string. */
export const plainText = (text: string, scope: BindScope): string =>
  fillText(text, scope)
    .map((s) => s.text)
    .join("");

/**
 * A card's summary, as an older build, web and Home's fallback draw it: the figure and its caption, the over caption
 * when its condition holds.
 */
export function bindSummary(
  summary: { figure: unknown; format?: Format | string; caption: string; overIf?: unknown; overCaption?: string },
  scope: BindScope,
): { figure: string; caption: string; over: boolean } {
  const over = summary.overIf !== undefined && holds(summary.overIf, scope);
  const v = valueOf(summary.figure, scope);
  const shown = typeof v === "number" && over ? Math.abs(v) : v;
  return { figure: formatValue(shown, summary.format, scope.currency), caption: plainText(over && summary.overCaption ? summary.overCaption : summary.caption, scope), over };
}
