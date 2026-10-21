/**
 * FIELD CONTEXT · step 1 · WRITE · user message
 * The app (name, description), the table (name, description), the field (name, type, choices, unit, currency) and the
 * table's other fields by name and type. The JSON Schema of the reply is appended by the shared JSON wrapper
 * (PROMPTS-SHARED/JSON-REPAIR).
 */
import type { FieldOptions, FieldType } from "@storelah/shared/domain/enums";
import { FIELD_TYPE_LABELS } from "@storelah/shared/registry/fields";

export type FieldContextPromptInput = {
  app: { name: string; description: string };
  table: { label: string; description: string };
  field: { label: string; type: FieldType; options: FieldOptions };
  /** The table's other fields, in order. */
  others: { label: string; type: FieldType }[];
  /** The money field's currency in words ("Malaysian ringgits (MYR)"): its own, else the tenant's. */
  currency?: string;
};

const withNote = (name: string, note: string) => (note.trim() ? `${name} (${note.trim()})` : name);

function fieldLine({ field, currency }: FieldContextPromptInput): string {
  const extra = [
    field.type === "select" && field.options.choices?.length ? `choices: ${field.options.choices.map((c) => c.label).join(", ")}` : null,
    field.type === "number" && field.options.unit ? `unit: ${field.options.unit}` : null,
    field.type === "currency" && currency ? `currency: ${currency}` : null,
  ].filter(Boolean);
  return `${field.label}, type ${FIELD_TYPE_LABELS[field.type] ?? field.type}${extra.length ? `; ${extra.join("; ")}` : ""}`;
}

export const fieldContextUserPrompt = (input: FieldContextPromptInput) => `App: ${withNote(input.app.name, input.app.description)}
Table: ${withNote(input.table.label, input.table.description)}
Column to describe: ${fieldLine(input)}
The table's other columns: ${input.others.length ? input.others.map((o) => `${o.label} (${FIELD_TYPE_LABELS[o.type] ?? o.type})`).join(", ") : "none"}

Return {"description": "<the line>"}.`;
