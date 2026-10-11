/**
 * Prompt -> app. The model returns a Blueprint (collections, fields, components)
 * that is validated against the schema below AND against the component
 * registry, then applied as plain INSERTs. No DDL is ever generated.
 */
import { Type, type Static } from "@sinclair/typebox";
import { eq } from "drizzle-orm";
import { APP_ICON_KEYS, ICON_COLOR_KEYS } from "@/lib/app-icons";
import { FIELD_TYPES } from "@/lib/db/schema";
import * as t from "@/lib/db/schema";
import { withTenant } from "@/lib/db/client";
import { BUILDER_TYPES, latestVersion, type CalendarConfig, type ComponentType } from "@/lib/registry/components";
import { lintBurndown, lintChartSeries, lintFunnel, lintHeatmap, type BurndownConfig, type FunnelConfig, type HeatmapConfig } from "@/lib/registry/charts";
import { lintFilterChips, lintKanban, lintUpcoming, type FilterChipsConfig, type KanbanConfig, type UpcomingConfig } from "@/lib/registry/lists";
import {
  lintGoal,
  lintLeaderboard,
  lintStreak,
  lintSummaryCompare,
  type GoalConfig,
  type LeaderboardConfig,
  type StreakConfig,
} from "@/lib/registry/metrics";
import { DESIGN_SYSTEM_PROMPT } from "@/prompts/PROMPTS-BUILD-APP/DESIGN/system";
import { designUserPrompt } from "@/prompts/PROMPTS-BUILD-APP/DESIGN/user";
import { validateComponentConfig } from "@/lib/registry/validate";
import { pickDateFieldKey } from "@/lib/registry/fields";
import { invalidateTenantSchema } from "@/lib/ingest/schema-cache";
import { generateModel, DESIGN_TIMEOUT_MS, generateValidatedJson } from "./qwen";
import { traced } from "./tracing";
import { withUsageStep } from "@/lib/usage/context";
import { NeedSchema, type Need } from "./need";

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
      { minItems: 1, maxItems: 4 },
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

/** Semantic checks the JSON Schema cannot express: cross-references and registry validity. */
export function lintBlueprint(bp: Blueprint): string[] {
  const errors: string[] = [];
  const collections = new Map(bp.collections.map((c) => [c.key, c]));
  if (collections.size !== bp.collections.length) errors.push("collection keys must be unique");

  for (const c of bp.collections) {
    const keys = new Set<string>();
    for (const f of c.fields) {
      if (keys.has(f.key)) errors.push(`collection ${c.key}: duplicate field key ${f.key}`);
      keys.add(f.key);
      if (f.type === "select" && !(f.options.choices && f.options.choices.length >= 2)) {
        errors.push(`collection ${c.key}, field ${f.key}: select fields need at least 2 choices`);
      }
      if (f.type !== "select" && f.options.choices) {
        errors.push(`collection ${c.key}, field ${f.key}: only select fields may have choices`);
      }
    }
    if (!c.fields.some((f) => f.type === "date" || f.type === "datetime")) {
      errors.push(`collection ${c.key}: needs one date or datetime field (with options.defaultNow true) so entries can be charted over time`);
    }
  }

  const formsFor = new Set<string>();
  /** Overview cards per collection (not forms, tables or chips), for the filter_chips rule below. */
  const cardsOn = new Map<string, number>();
  for (const comp of bp.components) {
    const key = (comp.config as { collection?: unknown }).collection;
    if (typeof key === "string" && !["form", "table", "filter_chips"].includes(comp.type)) cardsOn.set(key, (cardsOn.get(key) ?? 0) + 1);
  }
  // A colour card marks the page's headline: on every card it would mark nothing.
  const colored = bp.components.filter((c) => (c.config as { card?: unknown }).card === "color").length;
  if (colored > 2) errors.push(`card "color" is on ${colored} components: at most 2 (the page's headline cards); leave card out on the rest`);
  const chipsOn = new Set<string>();
  bp.components.forEach((comp, i) => {
    const where = `components[${i}] (${comp.type})`;
    if (comp.version !== latestVersion(comp.type as ComponentType)) {
      errors.push(`${where}: version must be ${latestVersion(comp.type as ComponentType)}`);
      return;
    }
    const v = validateComponentConfig(comp.type, comp.version, comp.config);
    if (!v.ok) {
      errors.push(...v.errors.map((e) => `${where}.config${e}`));
      return;
    }
    const cfg = comp.config as { collection: string; [k: string]: unknown };
    const col = collections.get(cfg.collection);
    if (!col) {
      errors.push(`${where}: unknown collection ${cfg.collection}`);
      return;
    }
    const fieldByKey = new Map(col.fields.map((f) => [f.key, f]));
    const needField = (key: string | undefined, label: string) => {
      if (key && !fieldByKey.has(key)) errors.push(`${where}: ${label} references unknown field ${key}`);
    };
    const add = (problems: string[]) => errors.push(...problems.map((e) => `${where}: ${e}`));
    switch (comp.type) {
      case "form":
        formsFor.add(cfg.collection);
        (cfg.fields as string[] | undefined)?.forEach((k) => needField(k, "fields"));
        break;
      case "table":
        (cfg.columns as string[]).forEach((k) => needField(k, "columns"));
        needField((cfg.sort as { field?: string } | undefined)?.field, "sort");
        break;
      case "chart": {
        const x = cfg.x as { field: string; bucket: string };
        const y = cfg.y as { aggregate: string; field?: string };
        needField(x.field, "x");
        needField(y.field, "y");
        if (y.aggregate !== "count" && !y.field) errors.push(`${where}: y.field is required unless aggregate is count`);
        const xf = fieldByKey.get(x.field);
        if (xf && x.bucket !== "value" && xf.type !== "date" && xf.type !== "datetime") {
          errors.push(`${where}: x.bucket ${x.bucket} needs a date field`);
        }
        const yf = y.field ? fieldByKey.get(y.field) : undefined;
        if (yf && y.aggregate !== "count" && yf.type !== "number" && yf.type !== "currency") {
          errors.push(`${where}: y.field must be a number or currency field`);
        }
        add(lintChartSeries(cfg as unknown as { kind: string; series?: string; stack?: string }, col));
        break;
      }
      case "summary_card": {
        needField(cfg.field as string | undefined, "field");
        if (cfg.aggregate !== "count" && !cfg.field) errors.push(`${where}: field is required unless aggregate is count`);
        add(lintSummaryCompare(cfg as unknown as { period: string; compare?: "previous" }));
        break;
      }
      case "calendar": {
        needField(cfg.dateField as string, "dateField");
        needField(cfg.titleField as string, "titleField");
        const heat = cfg.heat as CalendarConfig["heat"];
        if (heat && cfg.style !== "heatmap") errors.push(`${where}: heat is only for style heatmap`);
        if (heat?.aggregate === "sum") {
          if (!heat.field) errors.push(`${where}: heat.field is required when heat.aggregate is sum`);
          needField(heat.field, "heat.field");
          const hf = heat.field ? fieldByKey.get(heat.field) : undefined;
          if (hf && hf.type !== "number" && hf.type !== "currency") errors.push(`${where}: heat.field must be a number or currency field`);
        }
        if (heat?.thresholds?.some((t, i, all) => i > 0 && t <= all[i - 1])) errors.push(`${where}: heat.thresholds must be ascending`);
        break;
      }
      case "funnel":
        add(lintFunnel(cfg as unknown as FunnelConfig, col));
        break;
      case "heatmap":
        add(lintHeatmap(cfg as unknown as HeatmapConfig, col));
        break;
      case "burndown":
        add(lintBurndown(cfg as unknown as BurndownConfig, col));
        break;
      case "goal":
        add(lintGoal(cfg as unknown as GoalConfig, col));
        break;
      case "streak":
        add(lintStreak(cfg as unknown as StreakConfig, col));
        break;
      case "leaderboard":
        add(lintLeaderboard(cfg as unknown as LeaderboardConfig, col));
        break;
      case "upcoming":
        add(lintUpcoming(cfg as unknown as UpcomingConfig, col));
        break;
      case "kanban":
        add(lintKanban(cfg as unknown as KanbanConfig, col));
        break;
      case "filter_chips": {
        const chips = cfg as unknown as FilterChipsConfig;
        add(lintFilterChips(chips, col));
        const f = fieldByKey.get(chips.field);
        if (f?.type === "select" && (f.options.choices?.length ?? 0) < 3) errors.push(`${where}: filter chips need a select with at least 3 choices`);
        if ((cardsOn.get(cfg.collection) ?? 0) < 2) errors.push(`${where}: filter chips need at least 2 other cards on ${cfg.collection} to filter; remove them`);
        if (chipsOn.has(cfg.collection)) errors.push(`${where}: at most one filter_chips per collection`);
        chipsOn.add(cfg.collection);
        break;
      }
    }
  });
  for (const key of collections.keys()) {
    if (!formsFor.has(key)) errors.push(`collection ${key} has no form component; add one so users can enter data`);
  }
  return errors;
}

/** One app build, prompt to validated blueprint, as one LangSmith run in STORELAH-BUILD-APP. */
export const generateBlueprint = traced("build-app", generateBlueprintInner, { project: "build" });

/** Stages of a build as they really happen, for a progress display. */
export type BuildStep = (label: string) => void;

async function generateBlueprintInner(prompt: string, onStep?: BuildStep): Promise<{ blueprint: Blueprint; need: Need; attempts: number }> {
  onStep?.("Working out what you need, then the tables and components");
  // Logged as app building, also when the build chat's build_app tool runs it inside a chat turn.
  const { value, attempts } = await withUsageStep("blueprint", () => generateValidatedJson<BlueprintReply>({
    timeoutMs: DESIGN_TIMEOUT_MS,
    model: generateModel(),
    system: DESIGN_SYSTEM_PROMPT,
    prompt: designUserPrompt(prompt),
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
      const clash = await tx.select({ id: t.apps.id }).from(t.apps).where(eq(t.apps.slug, slug)).limit(1);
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
