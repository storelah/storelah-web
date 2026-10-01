/**
 * Field types: the vocabulary a collection's columns are built from.
 *
 * `recordSchemaFor(fields)` turns a collection's field rows into the JSON
 * Schema that every record must satisfy, whether it came from the form, from
 * the voice pipeline, or from the LLM. One validator, three entry paths.
 */
import { Type, type TSchema } from "@sinclair/typebox";
import type { Field, FieldType } from "@/lib/db/schema";

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: "Text",
  number: "Number",
  currency: "Amount (currency)",
  date: "Date",
  datetime: "Date and time",
  boolean: "Yes / no",
  select: "Choice",
};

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
  }
}

/**
 * JSON Schema for a whole record of the given collection.
 * Unknown keys are rejected so a stale or hallucinated key can never be stored.
 */
export function recordSchemaFor(fields: Pick<Field, "key" | "type" | "options" | "required">[]) {
  const properties: Record<string, TSchema> = {};
  const required: string[] = [];
  for (const f of fields) {
    properties[f.key] = valueSchemaFor(f);
    if (f.required) required.push(f.key);
  }
  return {
    type: "object",
    properties,
    required,
    additionalProperties: false,
  } as const;
}

/** Human-readable description of a collection's fields, used in LLM prompts. */
export function describeFields(fields: Field[]): string {
  return fields
    .map((f) => {
      const parts = [`- ${f.key} (${f.type}${f.required ? ", required" : ""}): ${f.label}`];
      if (f.description) parts.push(`. ${f.description}`);
      if (f.type === "select" && f.options.choices?.length) {
        parts.push(`. Allowed values: ${f.options.choices.map((c) => c.value).join(", ")}`);
      }
      if (f.type === "currency") parts.push(`. Currency ${f.options.currency ?? "MYR"}, digits only`);
      if (f.type === "number" && f.options.unit) parts.push(`. Unit ${f.options.unit}`);
      return parts.join("");
    })
    .join("\n");
}
