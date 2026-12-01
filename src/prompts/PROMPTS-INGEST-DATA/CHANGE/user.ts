/**
 * INGEST DATA · CHANGE · user message
 * The table (name, description, the fields a spoken change may set, with their contexts and allowed values), the
 * entry's current values, the person's earlier words about this entry (its captures of the last 7 days, oldest first:
 * context only) and the new words. Built in src/lib/ai/pipeline.ts changeEntry.
 */
import type { Collection, Field } from "@/lib/db/schema";
import { describeFields } from "@/lib/registry/fields";

export const changeUserPrompt = (
  collection: Pick<Collection, "label" | "description"> & { fields: Field[] },
  values: Record<string, unknown>,
  said: readonly string[],
  transcript: string,
  locale: { currency?: string; locale?: string } = {},
) => {
  const now = collection.fields.map((f) => `- ${f.key}: ${values[f.key] == null || values[f.key] === "" ? "(empty)" : JSON.stringify(values[f.key])}`).join("\n");
  const before = said.length ? `\n\nSaid about this entry before (context only, never a value):\n${said.map((s) => `- """${s}"""`).join("\n")}` : "";
  return `Table: ${collection.label} (${collection.description})\nFields:\n${describeFields(collection.fields, locale)}\n\nThe entry now:\n${now}${before}\n\nThe change: """${transcript}"""\n\nReturn {"changes": { ...only the fields to change... }}.`;
};
