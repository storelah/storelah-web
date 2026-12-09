/**
 * Field types: the vocabulary a collection's columns are built from.
 *
 * `recordSchemaFor(fields)` turns a collection's field rows into the JSON
 * Schema that every record must satisfy, whether it came from the form, from
 * the voice pipeline, or from the LLM. One validator, three entry paths.
 */
import { Type, type TSchema } from "@sinclair/typebox";
import { DEFAULT_LOCALE_PROFILE } from "../capture/locale";
import type { FieldLike } from "../domain/dto";
import type { FieldOptions, FieldType } from "../domain/enums";
import { LOCATION_LABEL_MAX } from "../location";

/** A field row as the registry reads it: the wire shape plus the reserved `required` flag and the description. */
type Field = FieldLike & { required?: boolean; description?: string };

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: "Text",
  number: "Number",
  currency: "Amount (currency)",
  date: "Date",
  datetime: "Date and time",
  boolean: "Yes / no",
  select: "Choice",
  location: "Place",
};

/** The shorter names the phone's Settings view gives the types. */
export const FIELD_TYPE_SHORT_LABELS: Record<FieldType, string> = {
  text: "Text",
  number: "Number",
  currency: "Money",
  date: "Date",
  datetime: "Date & time",
  boolean: "Yes / no",
  select: "Choice",
  location: "Place",
};

/** The currency a money column reads in when it stores none and nothing else is known (the tenant default). */
export const DEFAULT_CURRENCY = DEFAULT_LOCALE_PROFILE.currency;

/**
 * A column's options in a few words, as the Structure view lists them: a choice's labels, a money column's currency
 * (`defaultCurrency`, the tenant's, when none is stored), a number's unit; null when there is nothing to say.
 */
export function fieldOptionsSummary(
  field: { type: FieldType; options?: FieldOptions | null },
  defaultCurrency: string = DEFAULT_CURRENCY,
): string | null {
  const options = field.options ?? {};
  if (options.choices?.length) return options.choices.map((c) => c.label).join(", ");
  if (field.type === "currency") return options.currency || defaultCurrency;
  return options.unit || null;
}

/** "USD" → "US dollars" in `locale` (Intl's plural name), else the code itself. */
export function currencyName(code: string, locale = "en"): string {
  try {
    const parts = new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
      currencyDisplay: "name",
    }).formatToParts(2);
    const name = parts.find((p) => p.type === "currency")?.value;
    return name && name.toUpperCase() !== code.toUpperCase() ? name : code;
  } catch {
    return code;
  }
}

/**
 * The largest size a number or amount may have (a trillion either way). Totals, averages and the day's sum add these
 * up in Postgres and come back through `round2`, so an unbounded value (1e308) overflowed to Infinity and reached the
 * client as null, blanking a summary card. Bounded here, every entry path (form, voice, LLM) refuses it.
 */
export const MAX_FIELD_NUMBER = 1_000_000_000_000;

/**
 * The longest text a text column holds, in characters; the forms' text boxes stop there too. A note's 400 (the
 * templates' NOTE_MAX) counts its words, not its marks (notes/rich.ts noteLen), so a formatted note is stored longer
 * than 400 and stays within this.
 */
export const MAX_FIELD_TEXT = 2000;

const NOTE_LIKE =
  /\b(note|notes|description|details?|remarks?|memo|comments?|content|body|journal|summary|reason|log)\b/i;

/**
 * A text field that takes free prose (notes, description) rather than a short name (item, title, client). Its text may
 * carry a note's marks (round 97, notes/rich.ts): **bold**, *italic*, <u>underline</u>, "- " and "1. " lines.
 */
export function isNoteLike(f: { key: string; label?: string | null }): boolean {
  return NOTE_LIKE.test(f.key.replace(/_/g, " ")) || NOTE_LIKE.test(f.label ?? "");
}

/** A text field that holds a note (isNoteLike): shown in one line as its plain words (notes/rich.ts notePlain). */
export function isNoteField(f: { type: string; key?: string; label?: string | null }): boolean {
  return f.type === "text" && !!f.key && isNoteLike({ key: f.key, label: f.label });
}

/** A clock field's value (`options.clock`): 24-hour "HH:MM", the hour 00 to 23 and the minutes 00 to 59. */
export const CLOCK_PATTERN = "^([01]\\d|2[0-3]):[0-5]\\d$";

/**
 * What a caller may lift for one record: `signed` names the currency column that takes a negative (the table's
 * signed_field_key). Only a caller that may store one passes it, so speech never does. `kept` names the fields whose
 * stored value the write leaves as it was: a clock field among them isn't held to its pattern, so a time an older build
 * saved ("06:86", round 93) never blocks another edit, and nothing rewrites it.
 */
export type RecordSchemaOptions = { signed?: string | null; kept?: readonly string[] };

/**
 * JSON Schema for a single field value. `signed` lets a currency value go below 0, to minus a trillion; `kept` (a value
 * stored before, left as it was) lets a clock field hold what it holds.
 */
export function valueSchemaFor(
  field: Pick<Field, "type" | "options">,
  { signed = false, kept = false }: { signed?: boolean; kept?: boolean } = {},
): TSchema {
  switch (field.type) {
    case "text":
      return field.options.clock && !kept
        ? Type.String({ maxLength: MAX_FIELD_TEXT, pattern: CLOCK_PATTERN })
        : Type.String({ maxLength: MAX_FIELD_TEXT });
    case "number":
      return Type.Number({ minimum: -MAX_FIELD_NUMBER, maximum: MAX_FIELD_NUMBER });
    case "currency":
      return Type.Number({ minimum: signed ? -MAX_FIELD_NUMBER : 0, maximum: MAX_FIELD_NUMBER });
    case "date":
      return Type.String({ format: "date" });
    case "datetime":
      return Type.String({ format: "date-time" });
    case "boolean":
      return Type.Boolean();
    case "select": {
      const values = (field.options.choices ?? []).map((c) => c.value);
      // `enum` gives one readable error ("must be equal to one of the allowed values") instead of one per literal.
      return values.length > 0 ? Type.Unsafe<string>({ type: "string", enum: values }) : Type.String();
    }
    case "location":
      // { label, lat?, lng?, accuracy? } (../location.ts). A typed or spoken place arrives as a string and is turned
      // into { label } by validateRecord before this check.
      return Type.Object(
        {
          label: Type.String({ minLength: 1, maxLength: LOCATION_LABEL_MAX }),
          lat: Type.Optional(Type.Number({ minimum: -90, maximum: 90 })),
          lng: Type.Optional(Type.Number({ minimum: -180, maximum: 180 })),
          accuracy: Type.Optional(Type.Number({ minimum: 0 })),
          said: Type.Optional(Type.Boolean()),
        },
        { additionalProperties: false },
      );
  }
}

/** The same schema, also accepting null: a value that was not given. */
function nullable(schema: TSchema): TSchema {
  const { type, enum: allowed, ...rest } = schema as TSchema & { type?: string; enum?: unknown[] };
  return {
    ...rest,
    type: [type ?? "string", "null"],
    ...(allowed ? { enum: [...allowed, null] } : {}),
  } as unknown as TSchema;
}

/**
 * JSON Schema for a whole record of the given collection.
 * No field is mandatory: every value may be null. Unknown keys are rejected so
 * a stale or hallucinated key can never be stored. `signed` lifts the floor of that one currency column.
 */
export function recordSchemaFor(
  fields: Pick<Field, "key" | "type" | "options" | "required">[],
  { signed, kept }: RecordSchemaOptions = {},
) {
  const properties: Record<string, TSchema> = {};
  const required: string[] = [];
  for (const f of fields) {
    const value = valueSchemaFor(f, { signed: signed != null && f.key === signed, kept: !!kept?.includes(f.key) });
    // `required` is reserved (nothing sets it); if a field ever has it, null is not accepted.
    properties[f.key] = f.required ? value : nullable(value);
    if (f.required) required.push(f.key);
  }
  return {
    type: "object",
    properties,
    required,
    additionalProperties: false,
  } as const;
}

/**
 * Which field says WHEN an entry happened: the date/datetime field that
 * defaults to now, else the first date/datetime field. Stored on the
 * collection as `date_field_key` and mirrored into records.occurred_at.
 */
export function pickDateFieldKey(fields: Pick<Field, "key" | "type" | "options">[]): string | null {
  const dates = fields.filter((f) => f.type === "date" || f.type === "datetime");
  return (dates.find((f) => f.options.defaultNow) ?? dates[0])?.key ?? null;
}

/**
 * Which field adds up to a day's total ("Today · RM 121.00"): the first currency field, else the first number field,
 * in the order given (callers pass fields by position).
 */
export function pickAmountFieldKey(fields: Pick<Field, "key" | "type">[]): string | null {
  return (fields.find((f) => f.type === "currency") ?? fields.find((f) => f.type === "number"))?.key ?? null;
}

/**
 * Human-readable description of a collection's fields, used in LLM prompts. A money field without its own currency
 * reads in `opts.currency` (the tenant's), named in `opts.locale`.
 */
export function describeFields(fields: Field[], opts: { currency?: string; locale?: string } = {}): string {
  return fields
    .map((f) => {
      const parts = [`- ${f.key} (${f.type}): ${f.label}`];
      if (f.description) parts.push(`. ${f.description}`);
      if (f.type === "select" && f.options.choices?.length) {
        parts.push(`. Allowed values: ${f.options.choices.map((c) => c.value).join(", ")}`);
      }
      if (f.type === "currency") {
        const code = f.options.currency || opts.currency || DEFAULT_CURRENCY;
        const name = currencyName(code, opts.locale);
        parts.push(`. Currency ${code}${name !== code ? ` (${name})` : ""}, a plain number without symbols`);
      }
      if (f.type === "number" && f.options.unit) parts.push(`. Unit ${f.options.unit}`);
      if (f.type === "location")
        parts.push(". A place: the name as said, e.g. KLCC Park; null unless a place was said");
      if (f.type === "text" && !f.options.clock && isNoteLike(f))
        parts.push(". A note: its words may carry the note marks");
      return parts.join("");
    })
    .join("\n");
}
