/**
 * Request -> a custom view for one app (a "custom" component, src/lib/registry/custom.ts).
 * Qwen composes the view from the fixed vocabulary; the reply is validated against the schema,
 * linted against the app's real fields, and repaired once. Nothing is saved here: the caller shows
 * a preview and saves only when the person adds it (saveView in src/lib/apps.ts).
 */
import { Type, type Static } from "@sinclair/typebox";
import type { AppBundle } from "@/lib/apps";
import { CustomV1, lintCustom, type CustomConfig, type CustomQuery } from "@/lib/registry/custom";
import { countRecords, customData, type CustomResult } from "@/lib/records";
import { DESIGN_VIEW_SYSTEM_PROMPT } from "@/prompts/PROMPTS-DESIGN-VIEW/DESIGN/system";
import { designViewUserPrompt } from "@/prompts/PROMPTS-DESIGN-VIEW/DESIGN/user";
import { generateModel, DESIGN_TIMEOUT_MS, generateValidatedJson } from "./qwen";
import { traced } from "./tracing";
import { withUsageStep } from "@/lib/usage/context";
import { NeedSchema } from "./need";

export const PreviewResult = Type.Union([
  Type.Object({ kind: Type.Literal("value"), value: Type.Number() }, { additionalProperties: false }),
  Type.Object(
    { kind: Type.Literal("series"), points: Type.Array(Type.Object({ label: Type.String(), value: Type.Number() }, { additionalProperties: false }), { maxItems: 24 }) },
    { additionalProperties: false },
  ),
  Type.Object({ kind: Type.Literal("rows"), rows: Type.Array(Type.Record(Type.String(), Type.Unknown()), { maxItems: 24 }) }, { additionalProperties: false }),
]);

export const ViewDraftSchema = Type.Object(
  {
    /** The person's need, written first so the blocks are chosen to answer it (src/lib/ai/need.ts). */
    need: NeedSchema,
    title: Type.String({ minLength: 1, maxLength: 60 }),
    config: CustomV1,
    /** Example results per query name, to preview the design before the app has entries. Never saved. */
    preview: Type.Record(Type.String(), PreviewResult),
  },
  { additionalProperties: false },
);

export type ViewDraft = Static<typeof ViewDraftSchema>;

/**
 * A designed view ready to preview: the draft, the collection it reads (for formatting values), and
 * the data to draw it with. `example` is true when the collection has no entries yet and the preview
 * shows the model's example numbers; otherwise the preview is the real result of the view's queries.
 */
export type DesignedView = { kind: "blocks"; title: string; config: CustomConfig; preview: Record<string, CustomResult>; example: boolean; collection: AppBundle["collections"][number] };

function lintDraft(bundle: AppBundle, draft: ViewDraft): string[] {
  const col = bundle.collections.find((c) => c.key === draft.config.collection);
  if (!col) return [`config.collection: unknown collection ${draft.config.collection}; use one of ${bundle.collections.map((c) => c.key).join(", ")}`];
  const errors = lintCustom(draft.config, col.fields);
  for (const q of draft.config.queries) {
    const p = draft.preview[q.name];
    if (p && p.kind !== q.kind) errors.push(`preview.${q.name}: is ${p.kind}, but query ${q.name} is a ${q.kind} query`);
  }
  return errors;
}

/** Queries the model gave no example for preview as empty. */
export function completePreview(queries: CustomQuery[], preview: Record<string, unknown>): Record<string, CustomResult> {
  const out: Record<string, CustomResult> = { ...(preview as Record<string, CustomResult>) };
  for (const q of queries) {
    if (out[q.name]) continue;
    out[q.name] = q.kind === "value" ? { kind: "value", value: 0 } : q.kind === "series" ? { kind: "series", points: [] } : { kind: "rows", rows: [] };
  }
  return out;
}

async function designViewInner(tenantId: string, bundle: AppBundle, request: string): Promise<DesignedView> {
  const { value } = await withUsageStep("design", () => generateValidatedJson<ViewDraft>({
    timeoutMs: DESIGN_TIMEOUT_MS,
    model: generateModel(),
    system: DESIGN_VIEW_SYSTEM_PROMPT,
    prompt: designViewUserPrompt(
      {
        app: { name: bundle.app.name, description: bundle.app.description ?? "" },
        collections: bundle.collections.map((c) => ({ key: c.key, label: c.label, description: c.description ?? "", dateFieldKey: c.dateFieldKey, fields: c.fields })),
        existing: bundle.components.map((c) => `${c.title} (${c.type})`),
      },
      request,
    ),
    schema: ViewDraftSchema,
    lint: (draft) => lintDraft(bundle, draft),
    temperature: 0.5,
  }), "design_view");
  const collection = bundle.collections.find((c) => c.key === value.config.collection)!;
  // With entries, preview with the real numbers: the person judges the design on their own data.
  if ((await countRecords(tenantId, collection.id)) > 0) {
    return { kind: "blocks", title: value.title, config: value.config, preview: await customData(tenantId, collection, value.config.queries), example: false, collection };
  }
  return { kind: "blocks", title: value.title, config: value.config, preview: completePreview(value.config.queries, value.preview), example: true, collection };
}

/** One designed view, as a LangSmith run in STORELAH-BUILD-APP. */
export const designView = traced("design-view", designViewInner, { project: "build" });
