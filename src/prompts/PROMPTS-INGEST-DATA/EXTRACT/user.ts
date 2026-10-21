/**
 * INGEST DATA · step 3 · EXTRACT · user message
 * The table (name, description, fields with their contexts, allowed values and the currency a money field is in) and
 * the transcript exactly as it was heard or typed. The pipeline (src/lib/ingest/read-entry.ts extractRequest) appends
 * the person's earlier entries in the table as reference, and on the number re-check the flagged values.
 */
import type { Collection, Field } from "@/lib/db/schema";
import { describeFields } from "@/lib/registry/fields";

export const extractUserPrompt = (
  collection: Pick<Collection, "label" | "description"> & { fields: Field[] },
  transcript: string,
  locale: { currency?: string; locale?: string } = {},
) =>
  `Table: ${collection.label} (${collection.description})\nFields:\n${describeFields(collection.fields, locale)}\n\nEntry: """${transcript}"""\n\nReturn {"entries": [ ...one object per row... ]}.`;
