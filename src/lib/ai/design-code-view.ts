/**
 * Request -> a bespoke coded view for one app (a "code" component, src/lib/registry/code.ts).
 *
 *  1 PLAN        QWEN_MODEL_GENERATE, JSON: the queries the view reads, a design brief, example results. Validated and
 *                linted against the app's fields like a block view, repaired once.
 *  2 WRITE-CODE  QWEN_MODEL_CODE, text: one TSX file from the brief. Compiled with sucrase and checked against the import
 *                allowlist; on failure the errors go back to the model (up to 3 attempts in all).
 *  3 PREVIEW     the queries run on the real entries; with none yet, the plan's example results are shown instead.
 *
 * The browser then draws the file in its sandbox. If it throws there, `repairCodeView` sends that error back to the
 * coder once (the preview calls it automatically). Nothing is saved here: saveView saves on "Add to Overview".
 */
import { Type, type Static } from "@sinclair/typebox";
import type { ModelMessage } from "ai";
import type { AppBundle } from "@/lib/apps";
import { localToday } from "@/lib/format";
import { compileView, type CodeConfig } from "@/lib/registry/code";
import { Query, lintQueries } from "@/lib/registry/custom";
import { countRecords, customData, type CustomResult } from "@/lib/records";
import { activeTheme } from "@/lib/themes";
import { viewTheme, type ViewProps } from "@/lib/view-frame";
import { designViewUserPrompt } from "@/prompts/PROMPTS-DESIGN-VIEW/DESIGN/user";
import { PLAN_VIEW_SYSTEM_PROMPT } from "@/prompts/PROMPTS-DESIGN-VIEW/PLAN/system";
import { WRITE_CODE_SYSTEM_PROMPT, writeCodeRepairMessage } from "@/prompts/PROMPTS-DESIGN-VIEW/WRITE-CODE/system";
import { writeCodeUserPrompt } from "@/prompts/PROMPTS-DESIGN-VIEW/WRITE-CODE/user";
import { completePreview, PreviewResult } from "./design-view";
import { codeModel, generateModel, DESIGN_TIMEOUT_MS, generateValidatedJson } from "./qwen";
import { generateText, traced } from "./tracing";
import { NeedSchema } from "./need";
import { withUsageStep } from "@/lib/usage/context";

const PlanSchema = Type.Object(
  {
    /** The person's need, written first so the queries, brief and checklist follow from it (src/lib/ai/need.ts). */
    need: NeedSchema,
    title: Type.String({ minLength: 1, maxLength: 60 }),
    collection: Type.String({ minLength: 1, maxLength: 64 }),
    wide: Type.Boolean(),
    queries: Type.Array(Query, { minItems: 1, maxItems: 8 }),
    brief: Type.String({ minLength: 40, maxLength: 2000 }),
    /** Everything the request asks to see, one line each, with the field keys that line needs. Checked against the code. */
    requirements: Type.Array(
      Type.Object({ text: Type.String({ minLength: 4, maxLength: 200 }), fields: Type.Array(Type.String({ minLength: 1 }), { maxItems: 8 }) }, { additionalProperties: false }),
      { minItems: 1, maxItems: 10 },
    ),
    /** Example results per query name, to preview the design before the app has entries. Never saved. */
    preview: Type.Record(Type.String(), PreviewResult),
  },
  { additionalProperties: false },
);

type Plan = Static<typeof PlanSchema>;

/** A coded view ready to preview. `js` is the compiled file; `brief` and `request` come back with a repair request. */
export type DesignedCodeView = {
  kind: "code";
  title: string;
  config: CodeConfig;
  js: string;
  brief: string;
  request: string;
  preview: Record<string, CustomResult>;
  example: boolean;
  collection: AppBundle["collections"][number];
  theme: ViewProps["theme"];
  today: string;
};

/** Attempts per file, counting the first. */
const CODE_ATTEMPTS = 3;
/** A whole file takes longer than a JSON reply; this caps one attempt. */
const CODE_TIMEOUT_MS = 150_000;

function lintPlan(bundle: AppBundle, plan: Plan): string[] {
  const col = bundle.collections.find((c) => c.key === plan.collection);
  if (!col) return [`collection: unknown collection ${plan.collection}; use one of ${bundle.collections.map((c) => c.key).join(", ")}`];
  const errors = lintQueries(plan.queries, col.fields);
  const keys = new Set(col.fields.map((f) => f.key));
  plan.requirements.forEach((r, i) => {
    for (const f of r.fields) if (!keys.has(f)) errors.push(`requirements[${i}]: unknown field ${f}; use one of ${[...keys].join(", ")}`);
  });
  for (const q of plan.queries) {
    const p = plan.preview[q.name];
    if (p && p.kind !== q.kind) errors.push(`preview.${q.name}: is ${p.kind}, but query ${q.name} is a ${q.kind} query`);
  }
  return errors;
}

/** The file inside the reply's code fence (the longest, if there are several), or the whole reply. */
function extractCode(text: string): string {
  const blocks = [...text.matchAll(/```[a-zA-Z]*\s*\n([\s\S]*?)```/g)].map((m) => m[1]);
  return (blocks.sort((a, b) => b.length - a.length)[0] ?? text).trim();
}

/** Asks the coder for a file until one compiles within the allowlist, feeding each failure back. */
async function writeCode(messages: ModelMessage[], attempts = CODE_ATTEMPTS, check?: (source: string) => string[]): Promise<{ source: string; js: string }> {
  let errors: string[] = [];
  for (let attempt = 1; attempt <= attempts; attempt++) {
    // A retry after failed checks is logged as "<step>.retry", so the cost of fixing shows apart from the first file.
    const result = await withUsageStep(
      (step) => (attempt === 1 ? (step ?? "code") : `${step ?? "code"}.retry`),
      () =>
        generateText({
          model: codeModel(),
          system: WRITE_CODE_SYSTEM_PROMPT,
          messages,
          temperature: 0.5,
          maxRetries: 1,
          timeout: { totalMs: CODE_TIMEOUT_MS },
        }),
      "design_view",
    );
    const source = extractCode(result.text);
    const compiled = compileView(source);
    const missing = compiled.ok ? (check?.(source) ?? []) : [];
    if (compiled.ok && missing.length === 0) return { source, js: compiled.js };
    errors = compiled.ok ? missing : compiled.errors;
    messages = [...messages, { role: "assistant", content: result.text }, { role: "user", content: writeCodeRepairMessage(errors, "check") }];
  }
  throw new Error(`The view's code failed its checks after ${attempts} attempts: ${errors.join("; ")}`);
}

function codeContext(
  bundle: AppBundle,
  col: AppBundle["collections"][number],
  plan: Pick<Plan, "title" | "brief" | "queries"> & { requirements?: Plan["requirements"]; need?: Plan["need"] },
  preview: Record<string, unknown>,
) {
  return {
    need: plan.need,
    app: { name: bundle.app.name, description: bundle.app.description ?? "" },
    collection: { key: col.key, label: col.label, dateFieldKey: col.dateFieldKey, fields: col.fields },
    title: plan.title,
    brief: plan.brief,
    requirements: plan.requirements ?? [],
    queries: plan.queries,
    preview,
  };
}

/**
 * Deterministic check that the file can satisfy the plan's checklist: every field a requirement names must be
 * read somewhere in the source. Catches the common failure of a drawing that shows a shape but not the numbers,
 * names or dates the person asked for. Also rejects invented hex colours, which the sandbox cannot theme.
 */
export function coverageErrors(source: string, requirements: Plan["requirements"]): string[] {
  const errors: string[] = [];
  for (const r of requirements) {
    const missing = r.fields.filter((f) => !new RegExp(`(["'.\\s])${f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(source));
    if (missing.length) errors.push(`Requirement "${r.text}" is not drawn: the file never reads ${missing.join(", ")}. Show it as visible text, not behind a tap.`);
  }
  if (/["'\s(]#[0-9a-fA-F]{6}\b/.test(source)) errors.push("Invented hex colours found: use the CSS variables (var(--accent), var(--ok), var(--warn), var(--bad), var(--ink-3)) so the view follows the app's palette.");
  return errors;
}

async function designCodeViewInner(tenantId: string, bundle: AppBundle, request: string): Promise<DesignedCodeView> {
  const { value: plan } = await withUsageStep("plan", () => generateValidatedJson<Plan>({
    timeoutMs: DESIGN_TIMEOUT_MS,
    model: generateModel(),
    system: PLAN_VIEW_SYSTEM_PROMPT,
    prompt: designViewUserPrompt(
      {
        app: { name: bundle.app.name, description: bundle.app.description ?? "" },
        collections: bundle.collections.map((c) => ({ key: c.key, label: c.label, description: c.description ?? "", dateFieldKey: c.dateFieldKey, fields: c.fields })),
        existing: bundle.components.map((c) => `${c.title} (${c.type})`),
      },
      request,
    ),
    schema: PlanSchema,
    lint: (p) => lintPlan(bundle, p),
    temperature: 0.6,
  }), "design_view");
  const collection = bundle.collections.find((c) => c.key === plan.collection)!;
  const examples = completePreview(plan.queries, plan.preview);
  const { source, js } = await withUsageStep("code", () => writeCode([{ role: "user", content: writeCodeUserPrompt(codeContext(bundle, collection, plan, examples), request) }], CODE_ATTEMPTS, (src) => coverageErrors(src, plan.requirements)), "design_view");
  // With entries, preview with the real numbers: the person judges the design on their own data.
  const real = (await countRecords(tenantId, collection.id)) > 0;
  return {
    kind: "code",
    title: plan.title,
    config: { collection: collection.key, wide: plan.wide, queries: plan.queries, source },
    js,
    brief: plan.brief,
    request,
    preview: real ? await customData(tenantId, collection, plan.queries) : examples,
    example: !real,
    collection,
    theme: viewTheme(activeTheme(bundle.app)),
    today: localToday(),
  };
}

export type CodeRepairInput = { request: string; title: string; brief: string; config: CodeConfig; preview: Record<string, unknown>; error: string };

/** The file threw in the browser: one more round with the coder, given the error. Returns the new source and its compiled body. */
async function repairCodeViewInner(bundle: AppBundle, input: CodeRepairInput): Promise<{ config: CodeConfig; js: string }> {
  const col = bundle.collections.find((c) => c.key === input.config.collection);
  if (!col) throw new Error(`Unknown collection ${input.config.collection}`);
  const queryErrors = lintQueries(input.config.queries, col.fields);
  if (queryErrors.length) throw new Error(queryErrors.join("; "));
  const prompt = writeCodeUserPrompt(codeContext(bundle, col, { title: input.title, brief: input.brief, queries: input.config.queries }, input.preview), input.request);
  const { source, js } = await withUsageStep("repair", () => writeCode(
    [
      { role: "user", content: prompt },
      { role: "assistant", content: "```tsx\n" + input.config.source + "\n```" },
      { role: "user", content: writeCodeRepairMessage([input.error.slice(0, 1500)], "browser") },
    ],
    2,
  ), "design_view");
  return { config: { ...input.config, source }, js };
}

/** One designed coded view, as a LangSmith run in STORELAH-BUILD-APP. */
export const designCodeView = traced("design-code-view", designCodeViewInner, { project: "build" });
export const repairCodeView = traced("repair-code-view", repairCodeViewInner, { project: "build" });
