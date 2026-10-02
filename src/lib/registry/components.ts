/**
 * The component registry: the fixed set of UI building blocks a mini-app may
 * use. The LLM emits `{ type, version, config }` where
 * `config` must validate against the JSON Schema registered for that
 * type+version. The same schema drives validation on save, validation before
 * render, and the prompt that tells the LLM what it may generate. The one type
 * that carries model-written UI code is "code" (src/lib/registry/code.ts), and it
 * only ever runs inside a sandboxed iframe.
 *
 * Versioning rules (see the research doc, section 3.2): never edit a published
 * schema; add `version + 1` with a `migrateUp` from the previous version.
 */
import { Type, type Static, type TSchema } from "@sinclair/typebox";

import { AGGREGATES, BUCKETS, PERIODS } from "./vocab";
import { CodeV1 } from "./code";
import { CustomV1 } from "./custom";

export { AGGREGATES, BUCKETS, PERIODS };

const Key = Type.String({ minLength: 1, maxLength: 64, pattern: "^[a-z][a-z0-9_]*$" });

// ---- form v1 -----------------------------------------------------------------
export const FormV1 = Type.Object(
  {
    collection: Key,
    /** Subset and order of field keys to show; omitted = all fields in position order. */
    fields: Type.Optional(Type.Array(Key, { maxItems: 50 })),
    submitLabel: Type.Optional(Type.String({ maxLength: 40 })),
  },
  { additionalProperties: false, description: "A form that creates one record in a collection." },
);

// ---- table v1 ----------------------------------------------------------------
export const TableV1 = Type.Object(
  {
    collection: Key,
    columns: Type.Array(Key, { minItems: 1, maxItems: 20 }),
    sort: Type.Optional(
      Type.Object(
        { field: Key, direction: Type.Union([Type.Literal("asc"), Type.Literal("desc")]) },
        { additionalProperties: false },
      ),
    ),
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 500 })),
  },
  { additionalProperties: false, description: "A table listing records of a collection." },
);

// ---- chart v1 ----------------------------------------------------------------
export const ChartV1 = Type.Object(
  {
    collection: Key,
    kind: Type.Union([Type.Literal("bar"), Type.Literal("line"), Type.Literal("pie")]),
    x: Type.Object(
      {
        field: Key,
        /** How to group the x field: raw value, or a date bucket for date fields. */
        bucket: Type.Union(BUCKETS.map((b) => Type.Literal(b))),
      },
      { additionalProperties: false },
    ),
    y: Type.Object(
      {
        aggregate: Type.Union(AGGREGATES.map((a) => Type.Literal(a))),
        /** Required unless aggregate is count. */
        field: Type.Optional(Key),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false, description: "A chart aggregating records of a collection." },
);

// ---- summary_card v1 ---------------------------------------------------------
export const SummaryCardV1 = Type.Object(
  {
    collection: Key,
    label: Type.String({ maxLength: 60 }),
    aggregate: Type.Union(AGGREGATES.map((a) => Type.Literal(a))),
    field: Type.Optional(Key),
    period: Type.Union(PERIODS.map((p) => Type.Literal(p))),
  },
  { additionalProperties: false, description: "A single headline number (total, count, average) over a period." },
);

// ---- calendar v1 -------------------------------------------------------------
export const CalendarV1 = Type.Object(
  {
    collection: Key,
    dateField: Key,
    titleField: Key,
  },
  { additionalProperties: false, description: "A month calendar placing records on the day of their date field." },
);

export type ComponentType = "form" | "table" | "chart" | "summary_card" | "calendar" | "custom" | "code";

/** Types the app builder may put on a new app. "custom" and "code" are designed later, one view at a time (src/lib/ai/design-view.ts). */
export const BUILDER_TYPES: ComponentType[] = ["form", "table", "chart", "summary_card", "calendar"];

export type RegistryEntry<T extends TSchema = TSchema> = {
  type: ComponentType;
  version: number;
  schema: T;
  /** Transforms a config of version - 1 into this version. Absent on version 1. */
  migrateUp?: (previous: Record<string, unknown>) => Record<string, unknown>;
};

/** Every published (type, version). Order within a type must be ascending. */
export const REGISTRY: RegistryEntry[] = [
  { type: "form", version: 1, schema: FormV1 },
  { type: "table", version: 1, schema: TableV1 },
  { type: "chart", version: 1, schema: ChartV1 },
  { type: "summary_card", version: 1, schema: SummaryCardV1 },
  { type: "calendar", version: 1, schema: CalendarV1 },
  { type: "custom", version: 1, schema: CustomV1 },
  { type: "code", version: 1, schema: CodeV1 },
];

export type FormConfig = Static<typeof FormV1>;
export type TableConfig = Static<typeof TableV1>;
export type ChartConfig = Static<typeof ChartV1>;
export type SummaryCardConfig = Static<typeof SummaryCardV1>;
export type CalendarConfig = Static<typeof CalendarV1>;

export function latestVersion(type: ComponentType): number {
  return Math.max(...REGISTRY.filter((r) => r.type === type).map((r) => r.version));
}

export function registryEntry(type: string, version: number): RegistryEntry | undefined {
  return REGISTRY.find((r) => r.type === type && r.version === version);
}

/** Walks the migrateUp chain from `fromVersion` to the latest version of `type`. */
export function migrateConfig(type: ComponentType, fromVersion: number, config: Record<string, unknown>) {
  let version = fromVersion;
  let current = config;
  const latest = latestVersion(type);
  while (version < latest) {
    const next = registryEntry(type, version + 1);
    if (!next?.migrateUp) throw new Error(`No migration for ${type} v${version} -> v${version + 1}`);
    current = next.migrateUp(current);
    version += 1;
  }
  return { version, config: current };
}
