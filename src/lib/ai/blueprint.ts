/**
 * Prompt -> app. The model returns a Blueprint (collections, fields, components)
 * that is validated against the schema below AND against the component
 * registry, then applied as plain INSERTs. No DDL is ever generated.
 */
import { Type, type Static } from "@sinclair/typebox";
import { and, eq } from "drizzle-orm";
import { APP_ICON_KEYS, ICON_COLOR_KEYS } from "@/lib/app-icons";
import { FIELD_TYPES } from "@/lib/db/schema";
import * as t from "@/lib/db/schema";
import { withTenant } from "@/lib/db/client";
import { MAX_TABLES_PER_APP } from "@/lib/limits";
import { BUILDER_TYPES } from "@/lib/registry/components";
import { lintCollections, lintComponent, lintPage } from "@/lib/registry/rules";
import { DESIGN_SYSTEM_PROMPT } from "@/prompts/PROMPTS-BUILD-APP/DESIGN/system";
import { designFromBaseUserPrompt, designUserPrompt } from "@/prompts/PROMPTS-BUILD-APP/DESIGN/user";
import { pickDateFieldKey } from "@/lib/registry/fields";
import { invalidateTenantSchema } from "@/lib/ingest/schema-cache";
import { generateModel, DESIGN_TIMEOUT_MS, generateValidatedJson } from "./qwen";
import { traced } from "./tracing";
import { withUsageStep } from "@/lib/usage/context";
import { NeedSchema, type Need } from "./need";
import { structureLines, type Structure } from "./structure";

const Key = Type.String({ minLength: 1, maxLength: 64, pattern: "^[a-z][a-z0-9_]*$" });

export const BlueprintSchema = Type.Object(
  {
    app: Type.Object(
      {
        /** Shown under the app's icon every day: one or two words. */
        name: Type.String({ minLength: 1, maxLength: 24 }),
        slug: Type.String({ minLength: 1, maxLength: 40, pattern: "^[a-z][a-z0-9-]*$" }),
        description: Type.String({ maxLength: 300 }),
        icon: Type.Optional(Type.Union(APP_ICON_KEYS.map((k) => Type.Literal(k)))),
        iconColor: Type.Optional(Type.Union(ICON_COLOR_KEYS.map((k) => Type.Literal(k)))),
      },
      { additionalProperties: false },
    ),
    collections: Type.Array(
      Type.Object(
        {
          key: Key,
          label: Type.String({ minLength: 1, maxLength: 60 }),
          description: Type.String({ minLength: 1, maxLength: 300 }),
          fields: Type.Array(
            Type.Object(
              {
                key: Key,
                label: Type.String({ minLength: 1, maxLength: 60 }),
                type: Type.Union(FIELD_TYPES.map((f) => Type.Literal(f))),
                description: Type.String({ maxLength: 200 }),
                options: Type.Object(
                  {
                    choices: Type.Optional(
                      Type.Array(
                        Type.Object(
                          {
                            value: Type.String({ minLength: 1, maxLength: 40, pattern: "^[a-z0-9_]+$" }),
                            label: Type.String({ minLength: 1, maxLength: 60 }),
                            description: Type.Optional(Type.String({ maxLength: 160 })),
                          },
                          { additionalProperties: false },
                        ),
                        { maxItems: 30 },
                      ),
                    ),
                    unit: Type.Optional(Type.String({ maxLength: 20 })),
                    currency: Type.Optional(Type.String({ minLength: 3, maxLength: 3 })),
                    defaultNow: Type.Optional(Type.Boolean()),
                  },
                  { additionalProperties: false },
                ),
              },
              { additionalProperties: false },
            ),
            { minItems: 1, maxItems: 30 },
          ),
        },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: MAX_TABLES_PER_APP },
    ),
    components: Type.Array(
      Type.Object(
        {
          type: Type.Union(BUILDER_TYPES.map((t) => Type.Literal(t))),
          version: Type.Integer({ minimum: 1 }),
          title: Type.String({ minLength: 1, maxLength: 60 }),
          config: Type.Object({}, { additionalProperties: true }),
        },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: 20 },
    ),
  },
  { additionalProperties: false },
);

export type Blueprint = Static<typeof BlueprintSchema>;

/**
 * What the model replies with: the person's need first (pain point, decision, rules; src/lib/ai/need.ts), then the
 * blueprint. JSON is written in order, so the tables and components are designed after the need is spelled out.
 */
const BlueprintReplySchema = Type.Object({ need: NeedSchema, ...BlueprintSchema.properties }, { additionalProperties: false });
type BlueprintReply = Static<typeof BlueprintReplySchema>;

/**
 * Semantic checks the JSON Schema cannot express, all from the registry's rules (src/lib/registry/rules.ts): the
 * collections (keys, choices, a date field, the product limits), each component (version, schema, collection, its
 * module's lint) and the page across components (colour cards, filter chips, the card budget, a form per collection).
 */
export function lintBlueprint(bp: Blueprint): string[] {
  const collections = new Map(bp.collections.map((c) => [c.key, c]));
  const where = (i: number) => `components[${i}] (${bp.components[i].type})`;
  return [
    ...lintCollections(bp.collections),
    ...bp.components.flatMap((comp, i) => lintComponent(comp, collections, where(i))),
    ...lintPage(bp.components, collections, where),
  ];
}

/** One app build, prompt to validated blueprint, as one LangSmith run in STORELAH-BUILD-APP. */
export const generateBlueprint = traced("build-app", generateBlueprintInner, { project: "build" });

/** Stages of a build as they really happen, for a progress display. */
export type BuildStep = (label: string) => void;

/**
 * What a build starts from when the conversation began with a template: its name, its blueprint (designed views left
 * out: a build cannot make those) and the tables the person agreed to in the chat, if any were shown.
 */
export type BlueprintBase = { name: string; blueprint: Blueprint; agreed: Structure | null };

async function generateBlueprintInner(prompt: string, onStep?: BuildStep, base?: BlueprintBase): Promise<{ blueprint: Blueprint; need: Need; attempts: number }> {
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
  const { need, ...blueprint } = value;
  return { blueprint, need, attempts };
}

/**
 * Applies a validated blueprint as rows. Returns the new app's slug. `appearance` sets the palette at once; adopting a
 * template (src/lib/templates) goes through here too, so an adopted app is built exactly like a generated one.
 */
export async function applyBlueprint(
  tenantId: string,
  prompt: string,
  bp: Blueprint,
  appearance: { color?: t.AppColor | null; themed?: boolean } = {},
): Promise<{ appId: string; slug: string }> {
  return withTenant(tenantId, async (tx) => {
    // Keep slugs unique per tenant by suffixing.
    let slug = bp.app.slug;
    for (let n = 2; ; n++) {
      const clash = await tx.select({ id: t.apps.id }).from(t.apps).where(and(eq(t.apps.tenantId, tenantId), eq(t.apps.slug, slug))).limit(1);
      if (clash.length === 0) break;
      slug = `${bp.app.slug}-${n}`;
    }
    const [app] = await tx
      .insert(t.apps)
      .values({ tenantId, slug, name: bp.app.name, description: bp.app.description, prompt, icon: bp.app.icon ?? null, iconColor: bp.app.iconColor ?? null, ...appearance })
      .returning({ id: t.apps.id });

    for (const [ci, c] of bp.collections.entries()) {
      const [col] = await tx
        .insert(t.collections)
        .values({ tenantId, appId: app.id, key: c.key, label: c.label, description: c.description, dateFieldKey: pickDateFieldKey(c.fields), position: ci })
        .returning({ id: t.collections.id });
      await tx.insert(t.fields).values(
        c.fields.map((f, fi) => ({
          tenantId,
          collectionId: col.id,
          key: f.key,
          label: f.label,
          type: f.type,
          description: f.description,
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
  }).finally(() => invalidateTenantSchema(tenantId));
}
