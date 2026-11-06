/**
 * Prompt -> app. The model returns a Blueprint (collections, fields, components)
 * that is validated against the schema (packages/shared/src/build/blueprint.ts)
 * AND against the component registry, then applied as plain INSERTs. No DDL is ever generated.
 */
import { Type, type Static } from "@sinclair/typebox";
import { and, eq } from "drizzle-orm";
import { BlueprintSchema, lintBlueprint as lintShared, type Blueprint } from "@storelah/shared/build/blueprint";
import type { WritePolicy } from "@storelah/shared/domain/enums";
import { KeptValuesSchema, type KeptThreshold, type KeptValues } from "@storelah/shared/build/carry-widgets";
import * as t from "@/lib/db/schema";
import { withTenant, type Tx } from "@/lib/db/client";
import { validateComponentConfig } from "@/lib/registry/validate";
import { DESIGN_SYSTEM_PROMPT } from "@/prompts/PROMPTS-BUILD-APP/DESIGN/system";
import { designFromBaseUserPrompt, designUserPrompt } from "@/prompts/PROMPTS-BUILD-APP/DESIGN/user";
import { pickDateFieldKey } from "@/lib/registry/fields";
import { invalidateTenantSchema } from "@/lib/ingest/schema-cache";
import { generateModel, DESIGN_TIMEOUT_MS, generateValidatedJson } from "./qwen";
import { traced } from "./tracing";
import { withUsageStep } from "@/lib/usage/context";
import { NeedSchema, type Need } from "./need";
import { structureLines, type Structure } from "./structure";

// The schema and the lint are pure and live in the shared package (the Expo app reads them too); this file keeps
// the LLM call and the INSERTs.
export * from "@storelah/shared/build/blueprint";

/** lintBlueprint with the web's Ajv config check, as before the move. */
export const lintBlueprint = (bp: Blueprint): string[] => lintShared(bp, validateComponentConfig);

/**
 * What the model replies with: the person's need first (pain point, decision, rules; src/lib/ai/need.ts), then the
 * blueprint. JSON is written in order, so the tables and components are designed after the need is spelled out.
 */
const BlueprintReplySchema = Type.Object(
  // `kept`: from a template, the person's numbers for its kept cards (their budget, their weekly goal), by title.
  { need: NeedSchema, ...BlueprintSchema.properties, kept: Type.Optional(KeptValuesSchema) },
  { additionalProperties: false },
);
type BlueprintReply = Static<typeof BlueprintReplySchema>;

/** One app build, prompt to validated blueprint, as one LangSmith run in STORELAH-BUILD-APP. */
export const generateBlueprint = traced("build-app", generateBlueprintInner, { project: "build" });

/** Stages of a build as they really happen, for a progress display. */
export type BuildStep = (label: string) => void;

/**
 * What a build starts from when the conversation began with a template: its name, its blueprint (designed views left
 * out: a build cannot make those) and the tables the person agreed to in the chat, if any were shown.
 */
export type BlueprintBase = {
  name: string;
  blueprint: Blueprint;
  agreed: Structure | null;
  /**
   * The template's own cards left out of `blueprint` and put back after the build (its widgets): each by title, with
   * the limit or goal it holds now, which the reply's `kept` may set from the person's numbers.
   */
  kept?: KeptThreshold[];
};

async function generateBlueprintInner(
  prompt: string,
  onStep?: BuildStep,
  base?: BlueprintBase,
): Promise<{ blueprint: Blueprint; need: Need; attempts: number; kept: KeptValues }> {
  onStep?.(base ? `Starting from ${base.name}, then fitting it to how you work` : "Working out what you need, then the tables and components");
  // Logged as app building, also when the build chat's build_app tool runs it inside a chat turn.
  const { value, attempts } = await withUsageStep("blueprint", () => generateValidatedJson<BlueprintReply>({
    timeoutMs: DESIGN_TIMEOUT_MS,
    model: generateModel(),
    system: DESIGN_SYSTEM_PROMPT,
    prompt: base ? designFromBaseUserPrompt(prompt, base, base.agreed ? structureLines(base.agreed) : null) : designUserPrompt(prompt),
    schema: BlueprintReplySchema,
    lint: (reply) => lintBlueprint(reply),
    temperature: 0.3,
    onRepair: (errors) => onStep?.(`Fixing ${errors.length === 1 ? "1 problem" : `${errors.length} problems`} the checks found`),
  }), "build_app");
  onStep?.("Checked against the component registry");
  const { need, kept = [], ...blueprint } = value;
  return { blueprint, need, attempts, kept };
}

/** A table's rules, which only a template sets (packages/shared/src/records/write-policy.ts). */
export type TableRules = { writePolicy?: WritePolicy; schemaLocked?: boolean; signedFieldKey?: string | null };

/**
 * What an app gets beyond its blueprint: the palette at once, and from a template its link (`templateSlug`,
 * `templateRevision`), its frozen `config` and each table's rules by key.
 */
export type AppExtras = {
  color?: t.AppColor | null;
  themed?: boolean;
  templateSlug?: string;
  templateRevision?: number;
  config?: Record<string, unknown> | null;
  rules?: Record<string, TableRules>;
  /** The phone's key for the setup that made it (src/lib/templates/setup.ts). */
  clientKey?: string;
};

/**
 * Applies a validated blueprint as rows. Returns the new app's slug. Adopting a template (src/lib/templates) goes
 * through here too, so an adopted app is built exactly like a generated one. A locked schema's fields are written as
 * the app, as fields_guard (drizzle/0015_write_policy.sql) refuses anyone else.
 */
export async function applyBlueprint(tenantId: string, prompt: string, bp: Blueprint, extras: AppExtras = {}): Promise<{ appId: string; slug: string }> {
  return withTenant(tenantId, (tx) => applyBlueprintTx(tx, tenantId, prompt, bp, extras), buildsAsApp(extras) ? { actor: "app" } : {}).finally(() => invalidateTenantSchema(tenantId));
}

/** Whether a build writes as the app: a locked table, or one whose columns are locked, takes its fields from it alone. */
export const buildsAsApp = (extras: AppExtras): boolean => Object.values(extras.rules ?? {}).some((r) => r.schemaLocked || r.writePolicy === "locked");

/** applyBlueprint in the caller's transaction, which must be actor `app` when a table is locked. The caller invalidates the schema cache after commit. */
export async function applyBlueprintTx(tx: Tx, tenantId: string, prompt: string, bp: Blueprint, extras: AppExtras = {}): Promise<{ appId: string; slug: string }> {
  const { rules = {}, templateSlug, templateRevision, config, clientKey, ...appearance } = extras;
  // Keep slugs unique per tenant by suffixing.
  let slug = bp.app.slug;
  for (let n = 2; ; n++) {
    const clash = await tx.select({ id: t.apps.id }).from(t.apps).where(and(eq(t.apps.tenantId, tenantId), eq(t.apps.slug, slug))).limit(1);
    if (clash.length === 0) break;
    slug = `${bp.app.slug}-${n}`;
  }
  const [app] = await tx
    .insert(t.apps)
    .values({
      tenantId,
      slug,
      name: bp.app.name,
      description: bp.app.description,
      prompt,
      icon: bp.app.icon ?? null,
      iconColor: bp.app.iconColor ?? null,
      ...appearance,
      templateSlug: templateSlug ?? null,
      templateRevision: templateRevision ?? null,
      config: config ?? null,
      clientKey: clientKey ?? null,
    })
    .returning({ id: t.apps.id });

  for (const [ci, c] of bp.collections.entries()) {
    const r = rules[c.key] ?? {};
    const [col] = await tx
      .insert(t.collections)
      .values({
        tenantId,
        appId: app.id,
        key: c.key,
        label: c.label,
        description: c.description,
        dateFieldKey: pickDateFieldKey(c.fields),
        position: ci,
        writePolicy: r.writePolicy ?? "open",
        schemaLocked: r.schemaLocked ?? false,
        signedFieldKey: r.signedFieldKey ?? null,
      })
      .returning({ id: t.collections.id });
    await tx.insert(t.fields).values(
      c.fields.map((f, fi) => ({
        tenantId,
        collectionId: col.id,
        key: f.key,
        label: f.label,
        type: f.type,
        // The schema and lint refuse a blank one; the label is the backstop, as fields_description_nonempty refuses "".
        description: f.description.trim() || f.label,
        options: f.options,
        position: fi,
      })),
    );
  }
  await tx.insert(t.components).values(
    bp.components.map((comp, i) => ({
      tenantId,
      appId: app.id,
      type: comp.type,
      version: comp.version,
      title: comp.title,
      config: comp.config,
      position: i,
    })),
  );
  return { appId: app.id, slug };
}
