/**
 * The chart components that came after `chart`: funnel, heatmap (a year of days, or weekday x hour) and burndown
 * (spending against a budget), plus the stacked / grouped option of `chart` itself. Schemas, config types and the
 * cross-reference checks lintBlueprint runs on them. Same rules as components.ts: flat, non-recursive schemas (Qwen's
 * structured output rejects recursive ones), fields referenced by key, never edit a published version.
 *
 * Shared by server and client: no database access here.
 */
import { Type, type Static } from "@sinclair/typebox";
import { CARD_PROPS } from "./card";
import { HEAT_SHADES, PERIODS } from "./vocab";

const Key = Type.String({ minLength: 1, maxLength: 64, pattern: "^[a-z][a-z0-9_]*$" });
const Day = Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "A local day, YYYY-MM-DD." });

// ---- chart v1, added within v1: stacked / grouped series ----------------------------------------------------------

/**
 * Two optional keys added to chart@1 (additive, so no new version): `series` splits each bar or line by a select
 * field; `stack` says how bars of one bucket are drawn. Spread into ChartV1's properties.
 */
export const ChartSeriesProps = {
  series: Type.Optional(
    Type.String({
      minLength: 1,
      maxLength: 64,
      pattern: "^[a-z][a-z0-9_]*$",
      description: "bar or line only: a select field that splits each bucket into one series per choice (at most 6, the rest summed as Other).",
    }),
  ),
  stack: Type.Optional(
    Type.Union([Type.Literal("stacked"), Type.Literal("grouped")], {
      description: "bar with series only. stacked (default): one bar per bucket, split into its series. grouped: the series side by side.",
    }),
  ),
};

/** The chart config keys this file adds. ChartConfig gains them once ChartSeriesProps is spread into ChartV1. */
export type ChartSeriesOptions = { series?: string; stack?: "stacked" | "grouped" };

// ---- funnel v1 -------------------------------------------------------------------------------------------------------

export const FunnelV1 = Type.Object(
  {
    collection: Key,
    /** A select field: its choices, in order, are the stages. */
    stage: Key,
    aggregate: Type.Union([Type.Literal("count"), Type.Literal("sum")], { description: "count: entries per stage. sum: the total of `field` per stage." }),
    /** Required for sum: a number or currency field. */
    field: Type.Optional(Key),
    period: Type.Optional(Type.Union(PERIODS.map((p) => Type.Literal(p)), { description: "Only entries dated in this period (default all)." })),
    /** Added within v1 (optional): a white card (default) or one filled with the app's colour. */
    ...CARD_PROPS,
  },
  {
    additionalProperties: false,
    description: "A funnel: how many entries (or how much) reach each stage of a select field, in choice order, with the share of the first stage.",
  },
);
export type FunnelConfig = Static<typeof FunnelV1>;

// ---- heatmap v1 ------------------------------------------------------------------------------------------------------

export const HeatmapV1 = Type.Object(
  {
    collection: Key,
    layout: Type.Union([Type.Literal("year"), Type.Literal("weekday_hour")], {
      description: "year: the last 365 days as a GitHub-style grid of weeks. weekday_hour: a week (rows) by hour of day (columns); needs a datetime field.",
    }),
    /** A date or datetime field (datetime for weekday_hour). */
    dateField: Key,
    aggregate: Type.Union([Type.Literal("count"), Type.Literal("sum")], { description: "count: entries per cell. sum: the total of `field` per cell." }),
    /** Required for sum: a number or currency field. */
    field: Type.Optional(Key),
    thresholds: Type.Optional(
      Type.Array(Type.Number({ minimum: 0 }), {
        minItems: 1,
        maxItems: HEAT_SHADES,
        description: "Lowest value of each shade, ascending, at most 4. Omitted: spread over the active cells' values.",
      }),
    ),
    /** Added within v1 (optional): a white card (default) or one filled with the app's colour. */
    ...CARD_PROPS,
  },
  { additionalProperties: false, description: "A heatmap of when things happen: cells shaded darker for more entries or a larger total." },
);
export type HeatmapConfig = Static<typeof HeatmapV1>;

// ---- burndown v1 -----------------------------------------------------------------------------------------------------

export const BurndownV1 = Type.Object(
  {
    collection: Key,
    /** The number or currency field that is added up. */
    field: Key,
    /** A date or datetime field placing each entry on a day. */
    dateField: Key,
    budget: Type.Number({ minimum: 0.01, description: "The amount the period may use up." }),
    period: Type.Optional(
      Type.Union([Type.Literal("week"), Type.Literal("month")], { description: "The current week or month. Omit and give from and to for a fixed span (a trip)." }),
    ),
    from: Type.Optional(Day),
    /** The last day, inclusive. */
    to: Type.Optional(Day),
    /** Added within v1 (optional): a white card (default) or one filled with the app's colour. */
    ...CARD_PROPS,
  },
  {
    additionalProperties: false,
    description: "Spending against a budget: the running total over the period beside a dashed even-pace line from 0 to the budget, with what is left.",
  },
);
export type BurndownConfig = Static<typeof BurndownV1>;

// ---- lint ------------------------------------------------------------------------------------------------------------

/** What a lint needs of a collection: a Blueprint collection and a CollectionWithFields both fit. */
export type LintCollection = { fields: { key: string; type: string; options?: { choices?: { value: string }[] } }[] };

type Lint<C> = (config: C, collection: LintCollection) => string[];

const NUMERIC = ["number", "currency"];
const DATED = ["date", "datetime"];

/** Checks one field reference: it exists and is one of `types`. Returns the problem, or nothing. */
function fieldCheck(col: LintCollection, key: string | undefined, label: string, types: string[], what: string): string[] {
  if (!key) return [];
  const f = col.fields.find((x) => x.key === key);
  if (!f) return [`${label} references unknown field ${key}`];
  return types.includes(f.type) ? [] : [`${label} must be ${what}`];
}

/** sum needs a number or currency field (count ignores one). */
function aggregateCheck(col: LintCollection, aggregate: "count" | "sum", field: string | undefined): string[] {
  if (aggregate === "sum" && !field) return ["field is required when aggregate is sum"];
  return fieldCheck(col, field, "field", NUMERIC, "a number or currency field");
}

const ascending = (t: number[] | undefined) => !t?.some((v, i) => i > 0 && v <= t[i - 1]);

export const lintChartSeries: Lint<{ kind: string; series?: string; stack?: string }> = (cfg, col) => {
  const errors = fieldCheck(col, cfg.series, "series", ["select", "boolean"], "a select (or boolean) field");
  if (cfg.series && cfg.kind === "pie") errors.push("series is only for bar and line charts");
  if (cfg.stack && (!cfg.series || cfg.kind !== "bar")) errors.push("stack is only for a bar chart with series");
  return errors;
};

export const lintFunnel: Lint<FunnelConfig> = (cfg, col) => {
  const errors = fieldCheck(col, cfg.stage, "stage", ["select"], "a select field (its choices are the stages)");
  const stage = col.fields.find((f) => f.key === cfg.stage);
  if (stage?.type === "select" && (stage.options?.choices?.length ?? 0) < 2) errors.push("stage needs at least 2 choices");
  return [...errors, ...aggregateCheck(col, cfg.aggregate, cfg.field)];
};

export const lintHeatmap: Lint<HeatmapConfig> = (cfg, col) => {
  const errors =
    cfg.layout === "weekday_hour"
      ? fieldCheck(col, cfg.dateField, "dateField", ["datetime"], "a datetime field for layout weekday_hour (a date has no hour)")
      : fieldCheck(col, cfg.dateField, "dateField", DATED, "a date or datetime field");
  if (!ascending(cfg.thresholds)) errors.push("thresholds must be ascending");
  return [...errors, ...aggregateCheck(col, cfg.aggregate, cfg.field)];
};

export const lintBurndown: Lint<BurndownConfig> = (cfg, col) => {
  const errors = [
    ...fieldCheck(col, cfg.field, "field", NUMERIC, "a number or currency field"),
    ...fieldCheck(col, cfg.dateField, "dateField", DATED, "a date or datetime field"),
  ];
  const span = cfg.from !== undefined || cfg.to !== undefined;
  if (cfg.period && span) errors.push("give either period or from and to, not both");
  else if (!cfg.period && !(cfg.from && cfg.to)) errors.push("give period (week or month), or both from and to");
  else if (cfg.from && cfg.to && cfg.to < cfg.from) errors.push("to must not be before from");
  return errors;
};

/** The field keys each config reads: removing any of them leaves the component without data (dependents.ts). */
export const funnelFieldKeys = (cfg: FunnelConfig) => [cfg.stage, cfg.field].filter((k): k is string => !!k);
export const heatmapFieldKeys = (cfg: HeatmapConfig) => [cfg.dateField, cfg.field].filter((k): k is string => !!k);
export const burndownFieldKeys = (cfg: BurndownConfig) => [cfg.field, cfg.dateField];
