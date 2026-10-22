/**
 * A template's structure: the Blueprint an app build produces (../build/blueprint.ts), extended by only what an app
 * can have that a fresh build cannot: its colour palette (`color`, `themed`), designed views (`custom` components) and
 * a longer name (an app renamed after its build). Component order in the array is the page order (positions 0, 1, 2…).
 * Never any entries: a preview draws generated ones (sample.ts). The checks go through the validator seam
 * (../registry/validate.ts): the web passes its Ajv validator, as the build does.
 *
 * Checks, in two strengths:
 *  - errors: the spec cannot become a working app (bad shape, a config the registry refuses, a custom view whose
 *    queries point at nothing, more tables or fields than ../domain/limits.ts allows). Nothing with errors is saved,
 *    published or adopted.
 *  - warnings: what lintBlueprint would ask a fresh build to fix (a table without a form, say). An app someone has
 *    reshaped by hand may have these and still work, so they are reported, not enforced. Defaults have none.
 */
import { Type, type Static } from "@sinclair/typebox";
import { BlueprintSchema, lintBlueprint, type Blueprint } from "../build/blueprint";
import { APP_COLORS } from "../domain/enums";
import { MAX_FIELDS_PER_TABLE, MAX_TABLES_PER_APP } from "../domain/limits";
import { BUILDER_TYPES, latestVersion, type ComponentType } from "../registry/components";
import { lintCustom, type CustomConfig } from "../registry/custom";
import { validateAgainst, validateComponentConfig, validators, type Validator } from "../registry/validate";

const bp = BlueprintSchema.properties;

export const TEMPLATE_COMPONENT_TYPES: ComponentType[] = [...BUILDER_TYPES, "custom", "widget"];

export const TemplateSpecSchema = Type.Object(
  {
    app: Type.Object(
      {
        /** Up to 30 like a renamed app (a build names it in 24). */
        name: Type.String({ minLength: 1, maxLength: 30 }),
        /** The adopted app's slug, suffixed when the adopter already has one. */
        slug: bp.app.properties.slug,
        description: bp.app.properties.description,
        icon: bp.app.properties.icon,
        iconColor: bp.app.properties.iconColor,
        /** The palette (the web's src/lib/themes.ts); null or absent = plain. */
        color: Type.Optional(Type.Union([...APP_COLORS.map((c) => Type.Literal(c)), Type.Null()])),
        /** Whether the palette colours the app's own pages (apps.themed). Default true. */
        themed: Type.Optional(Type.Boolean()),
      },
      { additionalProperties: false },
    ),
    collections: Type.Array(bp.collections.items, { minItems: 1, maxItems: 8 }),
    components: Type.Array(
      Type.Object(
        {
          type: Type.Union(TEMPLATE_COMPONENT_TYPES.map((x) => Type.Literal(x))),
          version: Type.Integer({ minimum: 1 }),
          title: Type.String({ minLength: 1, maxLength: 60 }),
          config: Type.Object({}, { additionalProperties: true }),
        },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: 40 },
    ),
  },
  { additionalProperties: false },
);

export type TemplateSpec = Static<typeof TemplateSpecSchema>;
export type TemplateCollection = TemplateSpec["collections"][number];
export type TemplateField = TemplateCollection["fields"][number];
export type TemplateComponent = TemplateSpec["components"][number];

export type SpecCheck = { ok: true; spec: TemplateSpec; warnings: string[] } | { ok: false; errors: string[]; warnings: string[] };

/** The spec as the Blueprint applyBlueprint inserts (custom components included: the insert does not care). */
export function toBlueprint(spec: TemplateSpec): Blueprint {
  const { name, slug, description, icon, iconColor } = spec.app;
  return {
    app: { name, slug, description, ...(icon ? { icon } : {}), ...(iconColor ? { iconColor } : {}) },
    collections: spec.collections,
    components: spec.components,
  };
}

/** Errors and warnings (see the header) for anything claiming to be a spec. `v` checks shape and configs (default: the seam's strict validator). */
export function checkTemplateSpec(value: unknown, v: Validator = validators().strict): SpecCheck {
  const shape = validateAgainst<TemplateSpec>(TemplateSpecSchema, value, v);
  if (!shape.ok) return { ok: false, errors: shape.errors.map((e) => `spec${e}`), warnings: [] };
  const spec = shape.value;
  const errors: string[] = [];
  // The product limits (../domain/limits.ts) are errors, not warnings: the adopted app could not be built past them.
  if (spec.collections.length > MAX_TABLES_PER_APP) errors.push(`an app can have at most ${MAX_TABLES_PER_APP} tables (this has ${spec.collections.length})`);
  for (const c of spec.collections) {
    if (c.fields.length > MAX_FIELDS_PER_TABLE) errors.push(`collection ${c.key}: a table can have at most ${MAX_FIELDS_PER_TABLE} fields (this has ${c.fields.length})`);
  }
  const byKey = new Map(spec.collections.map((c) => [c.key, c]));
  spec.components.forEach((comp, i) => {
    const where = `components[${i}] (${comp.type})`;
    const latest = latestVersion(comp.type as ComponentType);
    if (comp.version !== latest) return void errors.push(`${where}: version must be ${latest}`);
    const cfg = validateComponentConfig(comp.type, comp.version, comp.config, v);
    if (!cfg.ok) return void errors.push(...cfg.errors.map((e) => `${where}.config${e}`));
    const key = (comp.config as { collection?: string }).collection;
    const col = key ? byKey.get(key) : undefined;
    if (!col) return void errors.push(`${where}: unknown collection ${key}`);
    if (comp.type === "custom") errors.push(...lintCustom(comp.config as CustomConfig, col.fields).map((e) => `${where}: ${e}`));
  });
  // lintBlueprint over the build-able part: its rules are a fresh build's, so they warn here.
  const builder = { ...toBlueprint(spec), components: spec.components.filter((c) => c.type !== "custom") };
  const warnings = lintBlueprint(builder, (type, version, config) => validateComponentConfig(type, version, config, v));
  return errors.length ? { ok: false, errors, warnings } : { ok: true, spec, warnings };
}
