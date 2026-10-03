/**
 * DESIGN VIEW (bespoke) · step 2 · WRITE-CODE · user message
 * The person's request, the collection's fields, the queries from the plan with example results, and the design brief.
 */
import type { Field } from "@/lib/db/schema";
import type { CustomQuery } from "@/lib/registry/custom";
import { needLines, type Need } from "@/lib/ai/need";

export type WriteCodeContext = {
  /** Why the person wants this view: pain point, decision, rules (from the plan). Absent on a repair. */
  need?: Need;
  app: { name: string; description: string };
  collection: { key: string; label: string; dateFieldKey: string | null; fields: Pick<Field, "key" | "label" | "type" | "options">[] };
  title: string;
  brief: string;
  /** The plan's checklist: each line names what must be visible and the field keys it reads. */
  requirements: { text: string; fields: string[] }[];
  queries: CustomQuery[];
  /** Example results by query name, the shape the component will receive. */
  preview: Record<string, unknown>;
};

function describeField(f: WriteCodeContext["collection"]["fields"][number]) {
  const extra = [
    f.options.currency && `currency ${f.options.currency}`,
    f.options.unit && `unit ${f.options.unit}`,
    f.options.choices?.length && `choices ${f.options.choices.map((c) => `${c.value} ("${c.label}")`).join(", ")}`,
  ].filter(Boolean);
  return `  - ${f.key} (${f.type}${extra.length ? `; ${extra.join("; ")}` : ""}): ${f.label}`;
}

function describeQuery(q: CustomQuery) {
  const what =
    q.kind === "value"
      ? `one number: ${q.aggregate}${q.field ? ` of ${q.field}` : ""}`
      : q.kind === "series"
        ? `${q.aggregate}${q.field ? ` of ${q.field}` : ""} per ${q.groupBy?.bucket === "value" ? q.groupBy.field : `${q.groupBy?.bucket} of ${q.groupBy?.field}`}`
        : `up to ${q.limit ?? 12} entries${q.sort ? `, by ${q.sort.field} ${q.sort.direction}` : ", newest first"}`;
  const scope = [q.period && q.period !== "all" && `this ${q.period}`, q.filters?.length && `where ${q.filters.map((f) => `${f.field} ${f.op} ${f.value ?? ""}`.trim()).join(" and ")}`].filter(Boolean);
  return `  - ${q.name} (${q.kind}): ${what}${scope.length ? `, ${scope.join(", ")}` : ""}`;
}

export const writeCodeUserPrompt = (ctx: WriteCodeContext, request: string) => `App: ${ctx.app.name}${ctx.app.description ? ` (${ctx.app.description})` : ""}
The person asked for: """${request}"""
${ctx.need ? `
Why they want it (every rule here must show, with its numbers and its colour):
${needLines(ctx.need)}
` : ""}
View title (shown above your card by the page): ${ctx.title}

Collection ${ctx.collection.key}: ${ctx.collection.label}.${ctx.collection.dateFieldKey ? ` Date field: ${ctx.collection.dateFieldKey}.` : ""}
${ctx.collection.fields.map(describeField).join("\n")}

Queries (keys of \`data\`):
${ctx.queries.map(describeQuery).join("\n")}

Example \`data\` (real data has the same shape and may be empty):
${JSON.stringify(ctx.preview, null, 1).slice(0, 6000)}

Design brief:
${ctx.brief}

Must be visible, each one (a check rejects the file otherwise):
${ctx.requirements.map((r, i) => `${i + 1}. ${r.text}${r.fields.length ? ` [reads ${r.fields.join(", ")}]` : ""}`).join("\n")}`;
