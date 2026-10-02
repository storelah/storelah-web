/**
 * Prompt -> app. The model returns a Blueprint (collections, fields, components)
 * that is validated against the schema below AND against the component
 * registry, then applied as plain INSERTs. No DDL is ever generated.
 */
import { Type, type Static } from "@sinclair/typebox";
import { eq } from "drizzle-orm";
import { FIELD_TYPES } from "@/lib/db/schema";
import * as t from "@/lib/db/schema";
import { withTenant } from "@/lib/db/client";
import { REGISTRY, latestVersion, type ComponentType } from "@/lib/registry/components";
import { validateComponentConfig } from "@/lib/registry/validate";
import { FIELD_TYPE_LABELS, pickDateFieldKey } from "@/lib/registry/fields";
import { generateModel, generateValidatedJson } from "./qwen";

const Key = Type.String({ minLength: 1, maxLength: 64, pattern: "^[a-z][a-z0-9_]*$" });

export const BlueprintSchema = Type.Object(
  {
    app: Type.Object(
      {
        name: Type.String({ minLength: 1, maxLength: 60 }),
        slug: Type.String({ minLength: 1, maxLength: 40, pattern: "^[a-z][a-z0-9-]*$" }),
        description: Type.String({ maxLength: 300 }),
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
          type: Type.Union(REGISTRY.map((r) => Type.Literal(r.type))),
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
        break;
      }
      case "summary_card": {
        needField(cfg.field as string | undefined, "field");
        if (cfg.aggregate !== "count" && !cfg.field) errors.push(`${where}: field is required unless aggregate is count`);
        break;
      }
      case "calendar":
        needField(cfg.dateField as string, "dateField");
        needField(cfg.titleField as string, "titleField");
        break;
    }
  });
  for (const key of collections.keys()) {
    if (!formsFor.has(key)) errors.push(`collection ${key} has no form component; add one so users can enter data`);
  }
  return errors;
}

function registryDescription(): string {
  return REGISTRY.map((r) => `- type "${r.type}" version ${r.version}: ${JSON.stringify(r.schema)}`).join("\n");
}

const SYSTEM = `You design small personal tracking apps for a no-code platform.
An app is: 1 to 4 collections (tables), each with fields (columns), plus a page of components from a fixed registry.
You never write code. You return JSON only.

Field types: ${FIELD_TYPES.map((f) => `${f} (${FIELD_TYPE_LABELS[f]})`).join(", ")}.
Rules:
- keys are snake_case ascii; labels are human readable. Keys are permanent, labels are cosmetic.
- no field is mandatory: fields have no "required" property, and an entry that leaves a field out stores null for it. Design every table so a row with only one value filled in still makes sense.
- every collection has exactly one "date" or "datetime" field with options.defaultNow = true, so entries can be charted over time.
- money fields use type "currency" with options.currency (default "MYR" for Malaysian users).
- categorical fields use type "select" with 3 to 8 choices; choice values are lowercase snake_case; add a short description per choice when the meaning is not obvious. These choices are what a decision model uses to label voice entries, so make them mutually exclusive and cover the common cases (add an "other" choice).
- give every field a one-line description that tells an extraction model how to fill it from a spoken sentence.
- component configs must validate against the registry schema of their type and reference only collections/fields you defined.
- a good page has: 1 to 3 summary_card components, one form per collection, one chart, one table; a calendar only when dates are the point (schedules, workouts, meals).
- collection descriptions are one sentence that lets a classifier decide whether a spoken entry belongs there.

Component registry (JSON Schema per type):
${registryDescription()}`;

export async function generateBlueprint(prompt: string): Promise<{ blueprint: Blueprint; attempts: number }> {
  const { value, attempts } = await generateValidatedJson<Blueprint>({
    model: generateModel(),
    system: SYSTEM,
    prompt: `Design an app for this request:\n"""${prompt}"""`,
    schema: BlueprintSchema,
    lint: lintBlueprint,
    temperature: 0.3,
  });
  return { blueprint: value, attempts };
}

/** Applies a validated blueprint as rows. Returns the new app's slug. */
export async function applyBlueprint(tenantId: string, prompt: string, bp: Blueprint): Promise<{ appId: string; slug: string }> {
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
      .values({ tenantId, slug, name: bp.app.name, description: bp.app.description, prompt })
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
  });
}
