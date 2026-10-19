/**
 * Field types: the vocabulary a collection's columns are built from.
 *
 * `recordSchemaFor(fields)` turns a collection's field rows into the JSON
 * Schema that every record must satisfy, whether it came from the form, from
 * the voice pipeline, or from the LLM. One validator, three entry paths.
 */
import { Type, type TSchema } from "@sinclair/typebox";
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

/** The shorter names the Structure view (web SchemaEditor, the phone's Settings view) gives the types. */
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

/**
 * A column's options in a few words, as the Structure view lists them: a choice's labels, a money column's currency
 * (MYR when none is stored), a number's unit; null when there is nothing to say.
 */
export function fieldOptionsSummary(field: { type: FieldType; options?: FieldOptions | null }): string | null {
  const options = field.options ?? {};
  if (options.choices?.length) return options.choices.map((c) => c.label).join(", ");
  if (field.type === "currency") return options.currency || "MYR";
  return options.unit || null;
}

/** JSON Schema for a single field value. */
export function valueSchemaFor(field: Pick<Field, "type" | "options">): TSchema {
  switch (field.type) {
    case "text":
      return Type.String({ maxLength: 2000 });
    case "number":
      return Type.Number();
    case "currency":
      return Type.Number({ minimum: 0 });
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
 * a stale or hallucinated key can never be stored.
 */
export function recordSchemaFor(fields: Pick<Field, "key" | "type" | "options" | "required">[]) {
  const properties: Record<string, TSchema> = {};
  const required: string[] = [];
  for (const f of fields) {
    // `required` is reserved (nothing sets it); if a field ever has it, null is not accepted.
    properties[f.key] = f.required ? valueSchemaFor(f) : nullable(valueSchemaFor(f));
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

/** Human-readable description of a collection's fields, used in LLM prompts. */
export function describeFields(fields: Field[]): string {
  return fields
    .map((f) => {
      const parts = [`- ${f.key} (${f.type}): ${f.label}`];
      if (f.description) parts.push(`. ${f.description}`);
      if (f.type === "select" && f.options.choices?.length) {
        parts.push(`. Allowed values: ${f.options.choices.map((c) => c.value).join(", ")}`);
      }
      if (f.type === "currency") parts.push(`. Currency ${f.options.currency ?? "MYR"}, digits only`);
      if (f.type === "number" && f.options.unit) parts.push(`. Unit ${f.options.unit}`);
      if (f.type === "location")
        parts.push(". A place: the name as said, e.g. KLCC Park; null unless a place was said");
      return parts.join("");
    })
    .join("\n");
}
