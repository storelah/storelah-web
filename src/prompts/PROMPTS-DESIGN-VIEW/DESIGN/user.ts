/**
 * DESIGN VIEW · step 1 · DESIGN · user message
 * The app's tables (keys, types, choices, descriptions), the views it already has, and the person's request.
 * The JSON Schema of the expected reply is appended by the shared JSON wrapper (PROMPTS-SHARED/JSON-REPAIR).
 */
import type { Field } from "@/lib/db/schema";

export type ViewContext = {
  app: { name: string; description: string };
  collections: { key: string; label: string; description: string; dateFieldKey: string | null; fields: Pick<Field, "key" | "label" | "type" | "description" | "options">[] }[];
  existing: string[];
};

function describeField(f: ViewContext["collections"][number]["fields"][number]) {
  const extra = [
    f.options.currency && `currency ${f.options.currency}`,
    f.options.unit && `unit ${f.options.unit}`,
    f.options.choices?.length && `choices ${f.options.choices.map((c) => c.value).join(", ")}`,
  ].filter(Boolean);
  return `    - ${f.key} (${f.type}${extra.length ? `; ${extra.join("; ")}` : ""}): ${f.label}${f.description ? `. ${f.description}` : ""}`;
}

export const designViewUserPrompt = (ctx: ViewContext, request: string) => `App: ${ctx.app.name}${ctx.app.description ? ` (${ctx.app.description})` : ""}

Collections:
${ctx.collections
  .map((c) => `  ${c.key}: ${c.label}. ${c.description}${c.dateFieldKey ? ` Date field: ${c.dateFieldKey}.` : ""}\n${c.fields.map(describeField).join("\n")}`)
  .join("\n")}

Views the app already has (do not repeat them): ${ctx.existing.length ? ctx.existing.join("; ") : "none"}

Design a view for this request:
"""${request}"""`;
