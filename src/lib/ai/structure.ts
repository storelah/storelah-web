/**
 * The tables and columns the builder proposes in a conversation, before anything is built: the `show_structure` tool's
 * input (src/lib/ai/build-chat.ts), drawn in the chat as a plain table (src/components/StructurePreview.tsx), and
 * handed to the blueprint as what the person agreed to. The product limits (src/lib/limits.ts) are part of the shape,
 * so a proposal past them is refused before it is ever shown. Pure: server or client.
 */
import { z } from "zod";
import { FIELD_TYPES } from "@storelah/shared/domain/enums";
import { MAX_FIELDS_PER_TABLE, MAX_TABLES_PER_APP } from "@/lib/limits";
import type { TemplateField, TemplateSpec } from "@/lib/templates/spec";

export const StructureSchema = z.object({
  tables: z
    .array(
      z.object({
        name: z.string().min(1).max(60).describe("The table's name, e.g. Workouts."),
        fields: z
          .array(
            z.object({
              name: z.string().min(1).max(60).describe("The column's name, e.g. Muscle group."),
              type: z.enum(FIELD_TYPES),
              choices: z.array(z.string().min(1).max(60)).max(8).optional().describe("For a select: its choices, in the person's words."),
              unit: z.string().max(20).optional().describe("For a number: its unit, e.g. kg."),
              currency: z.string().length(3).optional().describe("For a currency: the ISO code, e.g. MYR."),
            }),
          )
          .min(1)
          .max(MAX_FIELDS_PER_TABLE),
      }),
    )
    .min(1)
    .max(MAX_TABLES_PER_APP),
});

export type Structure = z.infer<typeof StructureSchema>;
export type StructureField = Structure["tables"][number]["fields"][number];

/** A template's tables as a structure: what the conversation starts from. */
export function structureOfSpec(spec: Pick<TemplateSpec, "collections">): Structure {
  return {
    tables: spec.collections.map((c) => ({
      name: c.label,
      fields: c.fields.map((f) => ({
        name: f.label,
        type: f.type,
        ...(f.options.choices?.length ? { choices: f.options.choices.map((ch) => ch.label) } : {}),
        ...(f.options.unit ? { unit: f.options.unit } : {}),
        ...(f.options.currency ? { currency: f.options.currency } : {}),
      })),
    })),
  };
}

/** A proposed column as a template field, so the template pages' wording (describe.ts fieldHint) can describe it. */
export function asTemplateField(f: StructureField): TemplateField {
  return {
    key: "",
    label: f.name,
    type: f.type,
    description: "",
    options: {
      ...(f.choices?.length ? { choices: f.choices.map((label) => ({ value: label, label })) } : {}),
      ...(f.unit ? { unit: f.unit } : {}),
      ...(f.currency ? { currency: f.currency } : {}),
    },
  };
}

/** One line per table, every choice listed: for a prompt. "Workouts: Exercise (text); Muscle group (select: Chest, Back)". */
export function structureLines(s: Structure): string {
  const field = (f: StructureField) => {
    const extra = [f.choices?.length ? f.choices.join(", ") : null, f.unit ?? null, f.currency ?? null].filter(Boolean).join(", ");
    return `${f.name} (${f.type}${extra ? `: ${extra}` : ""})`;
  };
  return s.tables.map((t) => `- ${t.name}: ${t.fields.map(field).join("; ")}`).join("\n");
}
