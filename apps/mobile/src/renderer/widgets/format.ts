// How a widget writes its numbers, read from the field it aggregates (its currency or unit lives in the field's
// options), so no kind ever names a currency. A big figure and the amounts in a list are written in full without
// empty cents ("RM 1,284", "RM 9.50", "48 min"); a bar's own label is the bare number ("120"); a figure in a tight
// spot is shortened from 1,000 up ("RM 1.3K"). A count (no field) is a plain number.
import { formatValue, shortNumber, shortValue } from "@storelah/shared/format";
import type { FieldLike } from "@storelah/shared/domain/dto";

type FieldShape = Pick<FieldLike, "type" | "options">;

export type Fmt = {
  /** In full, without ".00": "RM 1,284", "RM 9.50", "48 min", "12". */
  full: (v: number) => string;
  /** Rounded to a whole number, in full: "RM 97", "RM 1,284". */
  whole: (v: number) => string;
  /** The bare rounded number, no currency or unit, shortened from 1,000 up: a bar's label ("120", "1.2K"). */
  bare: (v: number) => string;
  /** Shortened from 1,000 up, with its currency or unit, and the full figure for VoiceOver. */
  short: (v: number) => { short: string; full: string };
};

const NUMERIC = new Set(["number", "currency"]);

/** Drops a currency's empty cents ("RM 1,284.00" → "RM 1,284"); keeps real ones ("RM 9.50"). */
const noEmptyCents = (s: string) => s.replace(/\.00(?=\D*$)/, "");

/** The number formats of a widget's field; without one (a count), plain numbers. */
export function fmtFor(field: FieldShape | undefined): Fmt {
  const numeric = field && NUMERIC.has(field.type) ? field : undefined;
  const full = (v: number) => (numeric ? noEmptyCents(formatValue(v, numeric)) : shortNumber(v).full);
  return {
    full,
    whole: (v) => full(Math.round(v)),
    bare: (v) => shortNumber(Math.round(v)).short,
    short: (v) => (numeric ? shortValue(v, numeric) : shortNumber(v)),
  };
}

/** Any field's value as a line writes it (a choice's label, a date, an amount without empty cents); "" for none. */
export function valueText(value: unknown, field: FieldShape | undefined): string {
  const s = formatValue(value, field);
  return field && NUMERIC.has(field.type) ? noEmptyCents(s) : s;
}
