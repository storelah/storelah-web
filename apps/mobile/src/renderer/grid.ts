// The Data page's grid in plain numbers and words (renderer/blocks/DataGrid.tsx): which column is the identifying one,
// what a cell shows for its field's type, the small type hint before each column name, and how wide each column is.
// Everything is read from the table's schema (field types and options), never from a field's key or a template, so
// every app's tables draw the same way. Pure, so it is tested alone.
import { DEFAULT_LOCALE_PROFILE } from "@storelah/shared/capture/locale";
import { localDayOf } from "@storelah/shared/clock";
import type { FieldLike } from "@storelah/shared/domain/dto";
import { formatDate, formatValue } from "@storelah/shared/format";
import { DEFAULT_CURRENCY } from "@storelah/shared/registry/fields";

import { optionsOf } from "@/lib/validate";
import type { Collection } from "@/renderer/views";

export type GridField = Pick<FieldLike, "key" | "label" | "type" | "options">;

/** A collection's fields as the grid and the record sheet read them (the options never null). */
export function gridFields(col: Pick<Collection, "fields">): GridField[] {
  return col.fields.map((f) => ({ key: f.key, label: f.label, type: f.type, options: optionsOf(f) }));
}

/** A column name's type hint: a short text ("T", "RM", "#") or one of the hint glyphs. */
export type TypeHint = { text: string } | { icon: "tag" | "calendar" | "checkbox" | "clock" | "pin" };

/** A number's unit that measures time: its column reads as a duration (the clock hint). */
const TIME_UNITS = new Set([
  "s",
  "sec",
  "secs",
  "second",
  "seconds",
  "min",
  "mins",
  "minute",
  "minutes",
  "h",
  "hr",
  "hrs",
  "hour",
  "hours",
]);

export const isDuration = (field: Pick<GridField, "type" | "options">): boolean =>
  field.type === "number" &&
  TIME_UNITS.has(
    String(field.options?.unit ?? "")
      .trim()
      .toLowerCase(),
  );

/** A currency's own sign as its amounts are written, from the shared formatter (a field with none: the default's). */
export function currencySign(currency: string | undefined): string {
  const written = formatValue(0, { type: "currency", options: { currency: currency ?? DEFAULT_CURRENCY } });
  return written.replace(/[\d.,\s -]/g, "") || (currency ?? "");
}

/** The hint before a column's name, by its field's type: the unit lives here, so the name never repeats it. */
export function typeHint(field: Pick<GridField, "type" | "options">): TypeHint {
  switch (field.type) {
    case "currency":
      return { text: currencySign(field.options?.currency) };
    case "number":
      return isDuration(field) ? { icon: "clock" } : { text: "#" };
    case "select":
      return { icon: "tag" };
    case "date":
    case "datetime":
      return { icon: "calendar" };
    case "boolean":
      return { icon: "checkbox" };
    case "location":
      return { icon: "pin" };
    default:
      return { text: "T" };
  }
}

// Hoisted once: Hermes without full Intl falls back to toFixed.
const AMOUNT = (() => {
  try {
    return new Intl.NumberFormat(DEFAULT_LOCALE_PROFILE.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  } catch {
    return null;
  }
})();

/** An amount as a cell writes it: two decimals, no sign (the column's hint carries it), "86.00", "1,284.50". */
export function amountText(n: number): string {
  return AMOUNT?.format(n) ?? n.toFixed(2);
}

/** A cell is a number: right-aligned in tabular figures. */
export const isNumeric = (field: Pick<GridField, "type">): boolean =>
  field.type === "currency" || field.type === "number";

/**
 * What a cell shows for a stored value, by its field's type: an amount bare ("86.00"), a number with its unit
 * ("48 min"), a date and a date-time's day as "21 Oct 2026", a choice's label, a place's words; "" for none. A boolean
 * is drawn as a checkbox, not words: its text is "".
 */
export function cellText(value: unknown, field: GridField): string {
  if (value == null || value === "") return "";
  switch (field.type) {
    case "currency": {
      const n = Number(value);
      return Number.isFinite(n) ? amountText(n) : String(value);
    }
    case "boolean":
      return "";
    case "date":
      return formatDate(String(value));
    case "datetime": {
      const day = localDayOf(value);
      return day ? formatDate(day) : String(value);
    }
    default:
      return formatValue(value, { type: field.type, options: field.options ?? {} });
  }
}

/**
 * The identifying column, pinned beside the ID: the first text field (the schema's order puts a table's name first,
 * "What", "Task", "Workout"), else the first field that is not a date; null for a table with no fields.
 */
export function identifyingField<F extends GridField>(fields: readonly F[]): F | null {
  return (
    fields.find((f) => f.type === "text") ??
    fields.find((f) => f.type !== "date" && f.type !== "datetime") ??
    fields[0] ??
    null
  );
}

/** The grid's measures in pt: what a column's width is made of. */
export const GRID = {
  /** Room around a cell's words (12 each side). */
  pad: 24,
  /** The type hint and its gap before the name. */
  hint: 22,
  /** A boolean's checkbox column holds the box, however short its name. */
  checkbox: 18,
  /** No column narrower or (but for its name) wider than these. */
  min: 64,
  max: 220,
  /** The pinned identifying column: its words truncate past it. */
  pinned: 120,
  /** The ID gutter ("#127"). */
  id: 52,
} as const;

/**
 * A column's width: as wide as its name with its hint, or its longest value, whichever is wider, plus the cell's
 * padding; a long value is held to GRID.max (it truncates there), a name never is. `measure` gives a text's drawn width
 * (a character estimate in tests, the font's metrics on the phone).
 */
export function columnWidth(
  field: GridField,
  values: readonly unknown[],
  measure: (text: string, header: boolean) => number,
): number {
  const head = GRID.hint + measure(field.label, true);
  const longest =
    field.type === "boolean"
      ? GRID.checkbox
      : values.reduce<number>((w, v) => Math.max(w, measure(cellText(v, field), false)), 0);
  const body = Math.min(longest, GRID.max - GRID.pad);
  return Math.max(GRID.min, Math.ceil(Math.max(head, body) + GRID.pad));
}

/**
 * A drawn width for the grid's 15 pt body and 13 pt header text, from Geist's average advance (about 0.6 em, so a
 * little over: a column is never narrower than its words).
 */
export function estimateWidth(text: string, header: boolean): number {
  return Math.ceil(text.length * (header ? 7.5 : 9));
}

/** Rows newest insert first: by their serial ID, highest first. */
export function byIdDesc<T extends { seq: number }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => b.seq - a.seq);
}

/** Rows whose shown words contain `query` in any column (case-insensitive); all of them for an empty query. */
export function matchRows<T extends { data: Record<string, unknown>; seq: number }>(
  rows: readonly T[],
  fields: readonly GridField[],
  query: string,
): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...rows];
  return rows.filter(
    (r) =>
      `#${r.seq}`.includes(q) ||
      fields.some((f) =>
        formatValue(r.data[f.key], { type: f.type, options: f.options ?? {} })
          .toLowerCase()
          .includes(q),
      ),
  );
}
