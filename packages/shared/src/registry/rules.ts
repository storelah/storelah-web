/**
 * The rules an app's structure must pass, in one place, beyond the JSON Schemas:
 *  - collection rules: unique keys, select choices, a date field, and the product limits (../domain/limits.ts);
 *  - component rules: the right version, a config valid against the registry, a known collection, then the type's own
 *    lint (its module in ./types: every field reference exists with the right type, numbers make sense);
 *  - page rules, across components: at most 2 colour cards, filter chips that have something to filter (one per
 *    collection), a budget of summary cards and charts, a form for every collection but a locked one.
 * lintBlueprint (src/lib/ai/blueprint.ts) runs all three on a model's reply and sends the problems back for a repair;
 * the template checks run them too. Every problem is one readable line, prefixed with where it is.
 *
 * The JSON Schema check goes through the validator seam (./validate.ts): Ajv on the web, which binds it at load, and
 * TypeBox elsewhere. A caller may still pass its own `validateConfig`.
 */
import { MAX_FIELDS_PER_TABLE, MAX_TABLES_PER_APP } from "../domain/limits";
import { isComponentType, latestVersion, moduleFor } from "./components";
import { DATED } from "./module";
import { validateComponentConfig } from "./validate";

/** Checks a config against the registry's JSON Schema for its type + version; errors are `<instancePath> <message>`. */
export type ConfigValidator = (type: string, version: number, config: unknown) => { ok: true } | { ok: false; errors: string[] };

/** The structure the rules read: a Blueprint and a template spec both fit. */
export type RuleField = { key: string; type: string; options: { choices?: { value: string; label?: string }[] } };
/** `write: "locked"` (a template's table only its engine writes) needs no form. */
export type RuleCollection = { key: string; fields: RuleField[]; write?: "open" | "locked" };
export type RuleComponent = { type: string; version: number; config: Record<string, unknown> };

/** Most colour cards on a page: the headline, never every card. */
export const MAX_COLOR_CARDS = 2;
/**
 * Hard ceilings per page, so a build cannot drown the decision in look-alike cards. The build prompt aims lower (at
 * most 2 summary cards and one chart); these only catch a page that clearly overdoes it.
 */
export const PAGE_BUDGET: Record<string, number> = { summary_card: 3, chart: 2 };
/** Filter chips need a select with at least this many choices, and this many other cards on their collection. */
const CHIPS_MIN_CHOICES = 3;
const CHIPS_MIN_CARDS = 2;
/** Types that are not cards a filter narrows (inputs, lists of every entry, the chips themselves). */
const NOT_FILTERED = new Set(["form", "table", "filter_chips"]);

const collectionOf = (config: Record<string, unknown>) => (typeof config.collection === "string" ? config.collection : undefined);

export function lintCollections(collections: RuleCollection[]): string[] {
  const errors: string[] = [];
  if (new Set(collections.map((c) => c.key)).size !== collections.length) errors.push("collection keys must be unique");
  if (collections.length > MAX_TABLES_PER_APP) errors.push(`an app has at most ${MAX_TABLES_PER_APP} collections (tables); this one has ${collections.length}, merge or drop some`);
  for (const c of collections) {
    if (c.fields.length > MAX_FIELDS_PER_TABLE) errors.push(`collection ${c.key}: at most ${MAX_FIELDS_PER_TABLE} fields per collection; it has ${c.fields.length}, keep the ones the rules need`);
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
    if (!c.fields.some((f) => (DATED as readonly string[]).includes(f.type))) {
      errors.push(`collection ${c.key}: needs one date or datetime field (with options.defaultNow true) so entries can be charted over time`);
    }
  }
  return errors;
}

/**
 * One component on its own: version, schema, collection, then its module's lint, each step only once the one before
 * passed. Problems are prefixed with `where`. `validateConfig` is the schema check (default: the seam's strict validator).
 */
export function lintComponent(
  comp: RuleComponent,
  collections: Map<string, RuleCollection>,
  where: string,
  validateConfig: ConfigValidator = (type, version, config) => validateComponentConfig(type, version, config),
): string[] {
  if (!isComponentType(comp.type)) return [`${where}: unknown component type ${comp.type}`];
  const latest = latestVersion(comp.type);
  if (comp.version !== latest) return [`${where}: version must be ${latest}`];
  const v = validateConfig(comp.type, comp.version, comp.config);
  if (!v.ok) return v.errors.map((e) => `${where}.config${e}`);
  const key = collectionOf(comp.config);
  const col = key ? collections.get(key) : undefined;
  if (!col) return [`${where}: unknown collection ${key}`];
  const m = moduleFor(comp.type)!;
  return [...m.lint(comp.config, col), ...m.lintRelated(comp.config, collections)].map((e) => `${where}: ${e}`);
}

/** The rules across components (see the header). `where(i)` names component i in a message. */
export function lintPage(components: RuleComponent[], collections: Map<string, RuleCollection>, where: (i: number) => string): string[] {
  const errors: string[] = [];
  const colored = components.filter((c) => c.config.card === "color").length;
  if (colored > MAX_COLOR_CARDS) errors.push(`card "color" is on ${colored} components: at most ${MAX_COLOR_CARDS} (the page's headline cards); leave card out on the rest`);

  for (const [type, max] of Object.entries(PAGE_BUDGET)) {
    const n = components.filter((c) => c.type === type).length;
    if (n > max) errors.push(`${n} ${type} components: at most ${max} per app; keep the ones that answer the decision`);
  }

  /** Cards a filter narrows, per collection. */
  const cardsOn = new Map<string, number>();
  for (const c of components) {
    const key = collectionOf(c.config);
    if (key && !NOT_FILTERED.has(c.type)) cardsOn.set(key, (cardsOn.get(key) ?? 0) + 1);
  }
  const chipsOn = new Set<string>();
  components.forEach((c, i) => {
    const key = collectionOf(c.config);
    if (c.type !== "filter_chips" || !key) return;
    const field = collections.get(key)?.fields.find((f) => f.key === c.config.field);
    if (field?.type === "select" && (field.options.choices?.length ?? 0) < CHIPS_MIN_CHOICES) errors.push(`${where(i)}: filter chips need a select with at least ${CHIPS_MIN_CHOICES} choices`);
    if ((cardsOn.get(key) ?? 0) < CHIPS_MIN_CARDS) errors.push(`${where(i)}: filter chips need at least ${CHIPS_MIN_CARDS} other cards on ${key} to filter; remove them`);
    if (chipsOn.has(key)) errors.push(`${where(i)}: at most one filter_chips per collection`);
    chipsOn.add(key);
  });

  const formsFor = new Set(components.filter((c) => c.type === "form").map((c) => collectionOf(c.config)));
  for (const [key, col] of collections) {
    if (!formsFor.has(key) && col.write !== "locked") errors.push(`collection ${key} has no form component; add one so users can enter data`);
  }
  return errors;
}
