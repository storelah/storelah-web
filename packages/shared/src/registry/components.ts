/**
 * The component registry: the fixed set of UI building blocks a mini-app may use, built from one module per type
 * (./types/<type>.ts, the interface in ./module.ts). The LLM emits `{ type, version, config }` where `config` must
 * validate against the JSON Schema of that type+version. The same module drives validation on save, validation and
 * migration before render, the lints, the field-removal plan, the layout and the prompt that tells the LLM what it may
 * generate. No type carries model-written UI code: even a designed view ("custom") is a declarative block spec drawn
 * by our own renderer.
 *
 * Everything below derives from MODULES: ComponentType, BUILDER_TYPES, OVERVIEW_TYPES, REGISTRY, KIND, the version
 * chain. Adding a type = a module here + its view (src/components/renderer/views); see docs/architecture/component-registry.md.
 *
 * Versioning rules (see the research doc, section 3.2): never edit a published schema; add `version + 1` with a
 * `migrateUp` from the previous version (defineComponent's `history` keeps the older ones).
 */
import type { Static, TSchema } from "@sinclair/typebox";
import type { ComponentModule, LintCollection, Tile, VersionEntry } from "./module";
import { blocks } from "./types/blocks";
import { burndown } from "./types/burndown";
import { calendar } from "./types/calendar";
import { chart } from "./types/chart";
import { custom } from "./types/custom";
import { filter_chips } from "./types/filter_chips";
import { form } from "./types/form";
import { funnel } from "./types/funnel";
import { goal } from "./types/goal";
import { heatmap } from "./types/heatmap";
import { kanban } from "./types/kanban";
import { leaderboard } from "./types/leaderboard";
import { streak } from "./types/streak";
import { summary_card } from "./types/summary_card";
import { table } from "./types/table";
import { upcoming } from "./types/upcoming";
import { widget } from "./types/widget";

export { AGGREGATES, BUCKETS, HEAT_SHADES, PERIODS } from "./vocab";
export type { ComponentModule, FieldRemoval, LintCollection, Tile, TileSize } from "./module";

/** Every component type, in prompt order (the builder's schemas are listed in this order). */
export const MODULES = [form, table, chart, summary_card, calendar, funnel, heatmap, burndown, goal, streak, leaderboard, upcoming, kanban, filter_chips, custom, widget, blocks] as const;

type AnyModule = (typeof MODULES)[number];
export type ComponentType = AnyModule["type"];
type ModuleOf<K extends ComponentType> = Extract<AnyModule, { type: K }>;
/** The latest config of a type. */
export type ConfigOf<K extends ComponentType> = Static<ModuleOf<K>["schema"]>;
/** A component whose config is typed by its type: narrow with `switch (c.type)`. */
export type TypedComponent = { [K in ComponentType]: { type: K; config: ConfigOf<K> } }[ComponentType];

const BY_TYPE = new Map<string, ComponentModule>(MODULES.map((m) => [m.type, m]));

export function isComponentType(type: string): type is ComponentType {
  return BY_TYPE.has(type);
}

/**
 * The module of a type, erased to plain configs, for the generic loops (lint, layout, field removal) over configs that
 * were validated against its schema. Undefined for a type no longer in the registry.
 */
export function moduleFor(type: string): ComponentModule | undefined {
  return BY_TYPE.get(type);
}

/**
 * Types a stored component by its module: the component itself, now narrowable by `type`, or null for an unknown
 * type. Its config must already have been migrated and validated against the latest schema (getAppBundle, the
 * template checks), which is what makes the cast sound; this is the one place it is made.
 */
export function typed<C extends { type: string; config: unknown }>(comp: C): (C & TypedComponent) | null {
  return isComponentType(comp.type) ? (comp as C & TypedComponent) : null;
}

/** The collection a config reads (every type has one), or undefined for a config that is not an object with one. */
export function collectionOf(config: unknown): string | undefined {
  const key = config && typeof config === "object" ? (config as { collection?: unknown }).collection : undefined;
  return typeof key === "string" ? key : undefined;
}

/** Types the app builder may put on a new app. "custom" is designed later, one view at a time (src/lib/ai/design-view.ts). */
export const BUILDER_TYPES: ComponentType[] = MODULES.filter((m) => m.builder).map((m) => m.type);

/** What an app's Overview draws: every card but forms and tables, which live in the My data view. */
export const OVERVIEW_TYPES: ComponentType[] = MODULES.filter((m) => m.onOverview).map((m) => m.type);

/** What each component is called in its menu and on template pages. */
export const KIND = Object.fromEntries(MODULES.map((m) => [m.type, m.label])) as Record<ComponentType, string>;

/** A component's bento tile (an unknown type or an invalid config gets a medium one). */
export function tileFor(type: string, config: unknown): Tile {
  return moduleFor(type)?.tile(config) ?? { size: "m" };
}

/** Problems of one validated config against its collection (the module's lint). */
export function lintConfig(type: string, config: unknown, collection: LintCollection): string[] {
  const m = moduleFor(type);
  return m ? m.lint(config, collection) : [`Unknown component ${type}`];
}

export type RegistryEntry<T extends TSchema = TSchema> = VersionEntry & { type: ComponentType; schema: T };

/** Every published (type, version). Order within a type is ascending. */
export const REGISTRY: RegistryEntry[] = MODULES.flatMap((m) => m.versions.map((v) => ({ ...v, type: m.type })));

export function latestVersion(type: ComponentType): number {
  return BY_TYPE.get(type)?.version ?? 0;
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

/**
 * The builder's menu as the build prompt prints it: per builder type, when to pick it (the module's `guidance`) and
 * its JSON Schema, verbatim, so the model can only pick from them.
 */
export function registryDescription(): string {
  return MODULES.filter((m) => m.builder)
    .flatMap((m) => m.versions.filter((v) => v.version === m.version).map((v) => `- type "${m.type}" version ${v.version}${m.guidance ? ` (for ${m.guidance})` : ""}: ${JSON.stringify(v.schema)}`))
    .join("\n");
}

// The config types and the shared vocabulary of each type, for loaders and renderers.
export type { FormConfig } from "./types/form";
export { TABLE_MAX_COLUMNS, type TableConfig } from "./types/table";
export type { ChartConfig, ChartSeriesOptions } from "./types/chart";
export { DIRECTIONS, type SummaryCardConfig, type SummaryCompareConfig } from "./types/summary_card";
export type { CalendarConfig } from "./types/calendar";
export type { FunnelConfig } from "./types/funnel";
export type { HeatmapConfig } from "./types/heatmap";
export type { BurndownConfig } from "./types/burndown";
export { GOAL_PERIODS, GOAL_STYLES, METRIC_AGGREGATES, type GoalConfig } from "./types/goal";
export type { StreakConfig } from "./types/streak";
export { LEADERBOARD_PERIODS, MAX_LEADERS, type LeaderboardConfig } from "./types/leaderboard";
export { UPCOMING_DEFAULTS, type UpcomingConfig } from "./types/upcoming";
export { KANBAN_DEFAULTS, type KanbanConfig } from "./types/kanban";
export type { FilterChipsConfig } from "./types/filter_chips";
export type { CustomConfig } from "./custom";
export type { BlocksConfig } from "./types/blocks";
export { WIDGET_KINDS, WIDGET_STATUS, type CaptionPart, type ValueLabels, type WidgetConfig, type WidgetKind, type WidgetSurface } from "./types/widget";
