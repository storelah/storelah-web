/**
 * INGEST DATA · step 3 · EXTRACT · user message
 * The table (name, description, fields with their descriptions and allowed values) and the transcript.
 */
import type { Collection, Field } from "@/lib/db/schema";
import { describeFields } from "@/lib/registry/fields";

export const extractUserPrompt = (collection: Pick<Collection, "label" | "description"> & { fields: Field[] }, transcript: string) =>
  `Table: ${collection.label} (${collection.description})\nFields:\n${describeFields(collection.fields)}\n\nEntry: """${transcript}"""\n\nReturn {"entries": [ ...one object per row... ]}.`;
