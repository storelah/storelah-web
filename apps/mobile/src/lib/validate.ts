// The app's validators (03-ARCHITECTURE.md, "Validation"): binds the shared TypeBox implementation behind the shared
// seam (@storelah/shared/registry/validate), so every check here gives the web's Ajv answers without Ajv. A typed entry
// is checked before it is sent, the way POST /api/records checks it (src/app/api/records/route.ts): blanks dropped, an
// empty entry refused, date fields that default to now filled, then the coercing record check. The server stays
// authoritative: what it answers is mapped onto the same inline errors.
import type { FieldOptions, FieldType } from "@storelah/shared/domain/enums";
import type { LocationValue } from "@storelah/shared/location";
import { setValidators, typeboxCoercing, typeboxStrict, validateRecord } from "@storelah/shared/registry/validate";

setValidators({ strict: typeboxStrict, coercing: typeboxCoercing });

/** A field as a form reads it: the bundle's field row (its `options` may be null on the wire). */
export type EntryField = {
  key: string;
  label: string;
  type: FieldType;
  options: unknown;
  required?: boolean;
};

/** A field's options, never null. */
export function optionsOf(field: { options: unknown }): FieldOptions {
  return field.options && typeof field.options === "object" ? (field.options as FieldOptions) : {};
}

/** What the form holds for one field: typed text, a switch, a chosen value, or nothing yet. */
export type RawValue = string | boolean | LocationValue | null | undefined;

/** The whole-entry message when nothing was filled in (the server's own words). */
export const EMPTY_ENTRY = "Fill in at least one field.";

export type EntryCheck =
  | { ok: true; data: Record<string, unknown> }
  /** `fields`: one message per field key; `message`: what is wrong with the entry as a whole. */
  | { ok: false; fields: Record<string, string>; message: string | null };

const blank = (v: RawValue) => v == null || (typeof v === "string" && v.trim() === "");

/**
 * Checks an entry before it is sent: the server's own steps (src/app/api/records/route.ts), in order. `today` is the
 * server's day (YYYY-MM-DD, app time zone) for a date that defaults to now; `now` the instant for a date and time.
 */
export function checkEntry(
  fields: readonly EntryField[],
  values: Readonly<Record<string, RawValue>>,
  { today, now = new Date() }: { today: string; now?: Date },
): EntryCheck {
  const cleaned: Record<string, unknown> = {};
  for (const f of fields) {
    const v = values[f.key];
    if (blank(v)) continue;
    cleaned[f.key] = typeof v === "string" ? fromInput(f, v.trim()) : v;
  }
  if (Object.keys(cleaned).length === 0) return { ok: false, fields: {}, message: EMPTY_ENTRY };
  for (const f of fields) {
    if ((f.type === "date" || f.type === "datetime") && cleaned[f.key] == null && optionsOf(f).defaultNow) {
      cleaned[f.key] = f.type === "date" ? today : now.toISOString();
    }
  }
  const rows = fields.map((f) => ({ key: f.key, type: f.type, options: optionsOf(f), required: f.required }));
  const v = validateRecord(rows, cleaned);
  if (v.ok) {
    // Only what was given (or defaulted): the server fills the rest with null itself.
    const { value: checked } = v;
    const data = Object.fromEntries(Object.entries(checked).filter(([, x]) => x !== null));
    return { ok: true, data };
  }
  return { ok: false, ...fieldErrors(fields, v.errors) };
}

const LOCAL_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})$/;

/**
 * Typed text as the value the record schema expects. A date and time typed as "2026-10-16 09:30" is the phone's local
 * time (what a person means), sent as the instant with its zone; anything else goes as typed, for the check to judge.
 */
export function fromInput(field: Pick<EntryField, "type">, text: string): string {
  if (field.type === "datetime") {
    const m = LOCAL_DATE_TIME.exec(text);
    if (m) {
      const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
      // Date rolls 2026-02-30 over to March: only a real day and time becomes an instant.
      if (d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] && +m[4] < 24) {
        return d.toISOString();
      }
    }
  }
  if (field.type === "number" || field.type === "currency") return text.replace(/,/g, "");
  return text;
}

/** How to fix a value of each type, said once per field. */
export function hintFor(field: Pick<EntryField, "type">): string {
  switch (field.type) {
    case "number":
      return "Enter a number.";
    case "currency":
      return "Enter an amount of 0 or more.";
    case "date":
      return "Enter a date as YYYY-MM-DD.";
    case "datetime":
      return "Enter a date and time as YYYY-MM-DD HH:MM.";
    case "select":
      return "Choose one of the options.";
    case "boolean":
      return "Choose yes or no.";
    case "text":
      return "Keep it under 2,000 characters.";
    case "location":
      return "Type the place, or use your current location.";
  }
}

const AT = /^\/([^/\s]+)\S*\s/;

/**
 * Validation messages (`/<key> <message>`, Ajv's form, from the shared check or the server's 400) as one message per
 * field, saying how to fix it; a message on no field (or an unknown one) becomes the entry's message.
 */
export function fieldErrors(
  fields: readonly Pick<EntryField, "key" | "type">[],
  errors: readonly string[],
): { fields: Record<string, string>; message: string | null } {
  const out: Record<string, string> = {};
  const rest: string[] = [];
  for (const e of errors) {
    const key = AT.exec(e)?.[1];
    const f = key ? fields.find((x) => x.key === key) : undefined;
    if (f) out[f.key] ??= hintFor(f);
    else rest.push(e);
  }
  return { fields: out, message: rest.length ? rest.join(" ") : null };
}
