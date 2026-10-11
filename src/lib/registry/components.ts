/**
 * The component registry: the fixed set of UI building blocks a mini-app may
 * use. The LLM emits `{ type, version, config }` where
 * `config` must validate against the JSON Schema registered for that
 * type+version. The same schema drives validation on save, validation before
 * render, and the prompt that tells the LLM what it may generate. No type carries
 * model-written UI code: even a designed view ("custom") is a declarative block
 * spec drawn by our own renderer.
 *
 * Versioning rules (see the research doc, section 3.2): never edit a published
 * schema; add `version + 1` with a `migrateUp` from the previous version.
 */
import { Type, type Static, type TSchema } from "@sinclair/typebox";

import { AGGREGATES, BUCKETS, HEAT_SHADES, PERIODS } from "./vocab";
import { CARD_PROPS } from "./card";
import { CustomV1 } from "./custom";
import { BurndownV1, ChartSeriesProps, FunnelV1, HeatmapV1 } from "./charts";
import { GoalV1, LeaderboardV1, StreakV1, SUMMARY_COMPARE_PROPS } from "./metrics";
import { FilterChipsV1, KanbanV1, UpcomingV1 } from "./lists";

export { AGGREGATES, BUCKETS, HEAT_SHADES, PERIODS };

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
    /** Added within v1 (optional): split bars / lines by a select, stacked or grouped. */
    ...ChartSeriesProps,
    /** Added within v1 (optional): a white card (default) or one filled with the app's colour. */
    ...CARD_PROPS,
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
    /** Added within v1 (optional): change against the previous period. */
    ...SUMMARY_COMPARE_PROPS,
    /** Added within v1 (optional): a white card (default) or one filled with the app's colour. */
    ...CARD_PROPS,
  },
  { additionalProperties: false, description: "A single headline number (total, count, average) over a period." },
);

// ---- calendar v1 -------------------------------------------------------------
export const CalendarV1 = Type.Object(
  {
    collection: Key,
    dateField: Key,
    titleField: Key,
    /** Added within v1 (optional, default "agenda"), so older configs are unchanged. */
    style: Type.Optional(
      Type.Union([Type.Literal("agenda"), Type.Literal("heatmap")], {
        description:
          "agenda (default): each day shows its newest entries. heatmap: each day is shaded by how much happened, darker for more, with a legend; for habits, workouts or daily spending, where frequency or intensity matters more than what each entry was.",
      }),
    ),
    heat: Type.Optional(
      Type.Object(
        {
          /** count: entries per day. sum: the total of a numeric field per day. */
          aggregate: Type.Union([Type.Literal("count"), Type.Literal("sum")]),
          /** Required for sum: a number or currency field. */
          field: Type.Optional(Key),
          /** Lowest value of each shade, ascending, at most 4. Days below the first stay empty. Omitted: the month's highest day is split into quarters. */
          thresholds: Type.Optional(Type.Array(Type.Number({ minimum: 0 }), { minItems: 1, maxItems: HEAT_SHADES })),
        },
        { additionalProperties: false, description: "heatmap only: what shades a day." },
      ),
    ),
    /** Added within v1 (optional): a white card (default) or one filled with the app's colour. */
    ...CARD_PROPS,
  },
  { additionalProperties: false, description: "A month calendar placing records on the day of their date field." },
);

export type ComponentType =
  | "form"
  | "table"
  | "chart"
  | "summary_card"
  | "calendar"
  | "funnel"
  | "heatmap"
  | "burndown"
  | "goal"
  | "streak"
  | "leaderboard"
  | "upcoming"
  | "kanban"
  | "filter_chips"
  | "custom";

/** Types the app builder may put on a new app. "custom" is designed later, one view at a time (src/lib/ai/design-view.ts). */
export const BUILDER_TYPES: ComponentType[] = [
  "form",
  "table",
  "chart",
  "summary_card",
  "calendar",
  "funnel",
  "heatmap",
  "burndown",
  "goal",
  "streak",
  "leaderboard",
  "upcoming",
  "kanban",
  "filter_chips",
];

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
  { type: "funnel", version: 1, schema: FunnelV1 },
  { type: "heatmap", version: 1, schema: HeatmapV1 },
  { type: "burndown", version: 1, schema: BurndownV1 },
  { type: "goal", version: 1, schema: GoalV1 },
  { type: "streak", version: 1, schema: StreakV1 },
  { type: "leaderboard", version: 1, schema: LeaderboardV1 },
  { type: "upcoming", version: 1, schema: UpcomingV1 },
  { type: "kanban", version: 1, schema: KanbanV1 },
  { type: "filter_chips", version: 1, schema: FilterChipsV1 },
  { type: "custom", version: 1, schema: CustomV1 },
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
