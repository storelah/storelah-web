/**
 * The component module: everything the platform knows about one component type, declared in one file under
 * ./types/<type>.ts and collected into the registry (./components.ts). Adding a type is writing one module plus its
 * view (src/components/renderer/views/<type>.tsx); every list, switch and prompt derives from the registry.
 *
 * A module is pure data and functions over plain configs: no database, no React, no directive. So the AI code, the
 * template checks, the Schema tab (a client component) and the server renderer can all import it.
 *
 * The interface, kept small on purpose:
 *  - identity and versions: `type`, the latest `version` + `schema`, older `versions` with their `migrateUp` chain;
 *  - page and prompt: `label` (its menu name), `builder` (the app builder may pick it), `onOverview`, `guidance`
 *    (one line on when the builder should pick it), `tile(config)` (its bento size);
 *  - rules: `lint(config, collection)` returns readable problems, every field reference and number checked;
 *    `lintRelated(config, collections)` checks what it reads of the app's other collections (a heatmap's `also`);
 *  - schema edits: `fieldKeys(config)`, `onFieldRemoved(config, key)` and `onFieldAdded(config, key)`, and
 *    `onRelatedFieldRemoved(config, collection, key)` for a field of another collection it reads.
 *
 * Methods are declared with method syntax on purpose: a module typed for its own config is then assignable to the
 * erased `ComponentModule` the registry loops over (configs reach it already validated against `schema`).
 */
import { Type, type Static, type TSchema } from "@sinclair/typebox";

/** Bento tile sizes. s: half a phone, a quarter of a wide screen. m: a whole phone, half a wide screen. l: the whole width. */
export type TileSize = "s" | "m" | "l";
/** A tile's size, and the width it is designed at (`fit`): narrower than that, it shrinks as a whole. */
export type Tile = { size: TileSize; fit?: number };

/** What a lint reads of a collection: a blueprint collection, a template's, and a CollectionWithFields all fit. */
export type LintField = { key: string; type: string; options?: { choices?: { value: string; label?: string }[] } };
export type LintCollection = { fields: LintField[] };
/** The app's collections by key, for a component that reads more than its own. */
export type LintCollections = ReadonlyMap<string, LintCollection>;

/** What removing a field does to a component: nothing, the component goes, or it keeps working with a new config. */
export type FieldRemoval<C> = "keep" | "remove" | { update: C };

/** One published (type, version). `migrateUp` turns a config of version - 1 into this one; absent on version 1. */
export type VersionEntry = { version: number; schema: TSchema; migrateUp?: (previous: Record<string, unknown>) => Record<string, unknown> };

export interface ComponentModule<T extends string = string, S extends TSchema = TSchema> {
  readonly type: T;
  /** The latest version and its schema: what the builder writes and the renderer reads. */
  readonly version: number;
  readonly schema: S;
  /** Every published version, ascending; the last is { version, schema }. Never edit a published schema. */
  readonly versions: readonly VersionEntry[];
  /** What the component is called in its menu and on template pages. */
  readonly label: string;
  /** The app builder may put it on a new app (BUILDER_TYPES). */
  readonly builder: boolean;
  /** Drawn on the app's Overview (OVERVIEW_TYPES); forms and tables live in My data. */
  readonly onOverview: boolean;
  /** When the builder should pick it: one line printed before its schema in the build prompt. */
  readonly guidance?: string;
  tile(config: Static<S>): Tile;
  /**
   * What the schema can't say about the config's own shape, checked wherever the schema is (validateComponentConfig):
   * a `blocks` card's tree. Default none.
   */
  check(config: Static<S>): string[];
  /** Every problem a JSON Schema cannot express: fields exist with the right types, numbers make sense. Empty when sound. */
  lint(config: Static<S>, collection: LintCollection): string[];
  /** Problems with what it reads of the app's other collections (unknown ones, wrong field types). Default none. */
  lintRelated(config: Static<S>, collections: LintCollections): string[];
  /** Every field key the config reads. */
  fieldKeys(config: Static<S>): string[];
  onFieldRemoved(config: Static<S>, fieldKey: string, remainingKeys: string[], types?: RemovalTypes): FieldRemoval<Static<S>>;
  /** The config with a newly added field in it (a table's column), or null to leave it as it is. */
  onFieldAdded(config: Static<S>, fieldKey: string): Static<S> | null;
  /** What removing a field of another collection it reads does to it. Default "keep". */
  onRelatedFieldRemoved(config: Static<S>, collectionKey: string, fieldKey: string, types?: RemovalTypes): FieldRemoval<Static<S>>;
}

type Definition<T extends string, S extends TSchema> = {
  type: T;
  schema: S;
  /** Default 1. */
  version?: number;
  /** The previous version → this one. Required from version 2. */
  migrateUp?: VersionEntry["migrateUp"];
  /** Older published versions, ascending. */
  history?: VersionEntry[];
  label: string;
  /** Default true. */
  builder?: boolean;
  /** Default true. */
  onOverview?: boolean;
  guidance?: string;
  /** Default a medium tile. */
  tile?: Tile | ((config: Static<S>) => Tile);
  check?: (config: Static<S>) => string[];
  lint: (config: Static<S>, collection: LintCollection) => string[];
  lintRelated?: (config: Static<S>, collections: LintCollections) => string[];
  fieldKeys: (config: Static<S>) => (string | undefined)[];
  /** Default: removed when it reads the field, kept otherwise. */
  onFieldRemoved?: (config: Static<S>, fieldKey: string, remainingKeys: string[], types?: RemovalTypes) => FieldRemoval<Static<S>>;
  onFieldAdded?: (config: Static<S>, fieldKey: string) => Static<S> | null;
  onRelatedFieldRemoved?: (
    config: Static<S>,
    collectionKey: string,
    fieldKey: string,
    types?: RemovalTypes,
  ) => FieldRemoval<Static<S>>;
};

export function defineComponent<const T extends string, S extends TSchema>(def: Definition<T, S>): ComponentModule<T, S> {
  const version = def.version ?? 1;
  if (version > 1 && !def.migrateUp) throw new Error(`${def.type} v${version} needs migrateUp`);
  const { tile = { size: "m" } } = def;
  const fieldKeys = (config: Static<S>) => def.fieldKeys(config).filter((k): k is string => !!k);
  return {
    type: def.type,
    version,
    schema: def.schema,
    versions: [...(def.history ?? []), { version, schema: def.schema, migrateUp: def.migrateUp }],
    label: def.label,
    builder: def.builder ?? true,
    onOverview: def.onOverview ?? true,
    guidance: def.guidance,
    tile: (config) => (typeof tile === "function" ? tile(config) : tile),
    check: def.check ?? (() => []),
    lint: def.lint,
    lintRelated: def.lintRelated ?? (() => []),
    fieldKeys,
    onFieldRemoved: def.onFieldRemoved ?? ((config, key) => (fieldKeys(config).includes(key) ? "remove" : "keep")),
    onFieldAdded: def.onFieldAdded ?? (() => null),
    onRelatedFieldRemoved: def.onRelatedFieldRemoved ?? (() => "keep"),
  };
}

// ---- the schema kit -------------------------------------------------------------------------------------------------

/** A field or collection key in a config: snake_case, as they are keyed. */
export const Key = Type.String({ minLength: 1, maxLength: 64, pattern: "^[a-z][a-z0-9_]*$" });

/** A union of string literals, with an optional description. */
export const literals = <V extends string>(values: readonly V[], description?: string) =>
  Type.Union(
    values.map((v) => Type.Literal(v)),
    description ? { description } : {},
  );

// ---- the lint kit: one set of field checks for every module ---------------------------------------------------------

export const NUMERIC = ["number", "currency"] as const;
export const DATED = ["date", "datetime"] as const;

/**
 * The field types around a column's removal, when the caller knows them: the removed column's and the remaining
 * columns'. A component that reads a field it does not name (a widget bucketing by the table's own date field) needs
 * them to tell whether it still can.
 */
export type RemovalTypes = { removed: string; remaining: readonly string[] };
export const GROUPABLE = ["select", "boolean"] as const;

// ---- only: one kind of entry ----------------------------------------------------------------------------------------

/**
 * Added within v1 (optional, no version bump) to the figures over every entry of a collection (summary_card, goal,
 * streak): count only the entries whose select or boolean field holds one of `values`. A water target in a table of
 * water and coffee is `{ field: "type", values: ["water"] }`. The data loaders AND it in like a filter chip
 * (`onlyFilters` in records/filters.ts), so the page's chips still narrow it further.
 */
export const ONLY_PROPS = {
  only: Type.Optional(
    Type.Object(
      {
        field: Key,
        values: Type.Array(Type.String({ minLength: 1, maxLength: 64 }), { minItems: 1, maxItems: 8 }),
      },
      {
        additionalProperties: false,
        description:
          'Count only the entries whose select (or boolean) field is one of these choice values (boolean: "true" or "false"), e.g. {"field":"type","values":["water"]} for a water target in a table that also logs coffee. Leave it out to count every entry.',
      },
    ),
  ),
};
export type Only = { field: string; values: string[] };

/** The values a select (its choice values) or boolean field can hold, as `only` names them. */
const valuesOf = (f: LintField): string[] => (f.type === "boolean" ? ["true", "false"] : (f.options?.choices ?? []).map((c) => c.value));

const words = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;

/**
 * The problems of a figure's `only` against its collection: a select or boolean field, values it can hold, and not
 * every value (that is no narrowing). Without `only`, a `label` that names some but not all choices of a select
 * ("Water" over a type of water and coffee) is a problem too: the figure would count the other choices as well.
 */
export function lintOnly(kit: ReturnType<typeof lintKit>, only: Only | undefined, label: string | undefined, collection: LintCollection): void {
  if (only) {
    const f = kit.need(only.field, "only.field", GROUPABLE, "a select or boolean field");
    if (!f) return;
    const allowed = valuesOf(f);
    for (const v of only.values) kit.check(allowed.includes(v), `only.values: ${v} is not a value of ${f.key} (${allowed.join(", ")})`);
    kit.check(duplicates(only.values).length === 0, "only.values lists a value twice");
    kit.check(!allowed.every((v) => only.values.includes(v)), `only lists every value of ${f.key}; leave only out to count every entry`);
    return;
  }
  if (!label) return;
  const said = words(label);
  for (const f of collection.fields) {
    if (f.type !== "select") continue;
    const choices = f.options?.choices ?? [];
    const named = choices.filter((c) => [c.value, c.label].some((n) => n && words(n).trim() && said.includes(words(n))));
    if (named.length === 0 || named.length === choices.length) continue;
    const values = named.map((c) => c.value);
    kit.errors.push(
      `label "${label}" names ${values.join(", ")} of ${f.key}, but the figure counts every entry; set only ${JSON.stringify({ field: f.key, values })} to count just those, or rename the label`,
    );
  }
}


/**
 * Collects a config's problems against its collection. `need` checks one field reference: it exists and, with
 * `types`, is one of them (returning the field when it is fine). `aggregate` checks an aggregate's field: required
 * and numeric unless the aggregate is count.
 */
export function lintKit(collection: LintCollection) {
  const errors: string[] = [];
  const byKey = new Map(collection.fields.map((f) => [f.key, f]));
  const need = (key: string | undefined, label: string, types?: readonly string[], what?: string): LintField | undefined => {
    if (!key) return undefined;
    const f = byKey.get(key);
    if (!f) {
      errors.push(`${label} references unknown field ${key}`);
      return undefined;
    }
    if (types && !types.includes(f.type)) {
      errors.push(`${label} must be ${what ?? `a ${types.join(" or ")} field`} (${key} is ${f.type})`);
      return undefined;
    }
    return f;
  };
  const aggregate = (agg: string, field: string | undefined, label = "field") => {
    if (agg === "count") return void need(field, label);
    if (!field) errors.push(`${label} is required unless aggregate is count`);
    need(field, label, NUMERIC, "a number or currency field");
  };
  /** A select needs at least `min` choices to be grouped by. */
  const choices = (f: LintField | undefined, label: string, min = 2) => {
    if (f?.type === "select" && (f.options?.choices?.length ?? 0) < min) errors.push(`${label} ${f.key} needs at least ${min} choices`);
  };
  const check = (ok: boolean, problem: string) => {
    if (!ok) errors.push(problem);
  };
  return { errors, need, aggregate, choices, check, field: (key: string | undefined) => (key ? byKey.get(key) : undefined) };
}

/** Thresholds and other steps must strictly rise. */
export const ascending = (values: readonly number[] | undefined) => !values?.some((v, i) => i > 0 && v <= values[i - 1]);

/** No key twice in a list (a table's columns, a form's fields). */
export const duplicates = (keys: readonly string[]) => keys.filter((k, i) => keys.indexOf(k) !== i);

/** The config without the given keys. */
export function omit<C extends object>(config: C, ...keys: string[]): C {
  return Object.fromEntries(Object.entries(config).filter(([k]) => !keys.includes(k))) as C;
}
