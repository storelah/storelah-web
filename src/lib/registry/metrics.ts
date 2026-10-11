/**
 * Pre-built number components: `goal` (an aggregate against a target), `streak` (consecutive days with entries) and
 * `leaderboard` (the top groups by an aggregate), plus the optional "vs previous period" keys of summary_card@1.
 *
 * Each schema is flat (no nesting beyond one level, nothing recursive): the model's structured-output mode rejects
 * recursive schemas. Each type has a lint `(config, collection) => string[]` for what the schema cannot say: that
 * the referenced fields exist and have the right types. lintBlueprint calls it; so can a save path.
 *
 * No imports from ./components (which registers these), so there is no import cycle.
 */
import { Type, type Static } from "@sinclair/typebox";
import type { Field } from "@/lib/db/schema";
import { CARD_PROPS } from "./card";

const Key = Type.String({ minLength: 1, maxLength: 64, pattern: "^[a-z][a-z0-9_]*$" });
const literals = <T extends string>(values: readonly T[], description?: string) =>
  Type.Union(
    values.map((v) => Type.Literal(v)),
    description ? { description } : {},
  );

/** Aggregates a goal or leaderboard may use (min / max make no sense against a target or as a ranking). */
export const METRIC_AGGREGATES = ["count", "sum", "avg"] as const;
/** Periods a goal may cover: a target is always for a stretch of time, never "all time". */
export const GOAL_PERIODS = ["today", "week", "month", "year"] as const;
/** Periods a leaderboard may cover ("all" = every entry). */
export const LEADERBOARD_PERIODS = ["today", "week", "month", "year", "all"] as const;
export const GOAL_STYLES = ["bar", "ring", "gauge"] as const;
export const DIRECTIONS = ["up", "down"] as const;
/** Most rows a leaderboard shows. */
export const MAX_LEADERS = 10;

// ---- goal v1 -------------------------------------------------------------------
export const GoalV1 = Type.Object(
  {
    collection: Key,
    aggregate: literals(METRIC_AGGREGATES),
    /** The number or currency field to aggregate. Required unless aggregate is count. */
    field: Type.Optional(Key),
    period: literals(GOAL_PERIODS),
    target: Type.Number({ minimum: 0, description: "The figure to reach (up) or stay under (down) within the period." }),
    style: Type.Optional(literals(GOAL_STYLES, "bar (default): a progress track. ring: a compact ring with the percentage. gauge: a half-dial.")),
    direction: Type.Optional(
      literals(DIRECTIONS, "up (default): more is better, reach the target (steps, savings). down: stay under the target, a limit (calories, spending)."),
    ),
    /** Show where the figure should be by today if it grows evenly over the period. week / month / year only. Default true. */
    pace: Type.Optional(Type.Boolean()),
    /** A short name for the figure, e.g. "Steps", "Spent". Optional. */
    label: Type.Optional(Type.String({ maxLength: 40 })),
    /** Added within v1 (optional): a white card (default) or one filled with the app's colour. */
    ...CARD_PROPS,
  },
  { additionalProperties: false, description: "Progress of one aggregate over a period towards a numeric target (or against a limit)." },
);
export type GoalConfig = Static<typeof GoalV1>;

// ---- streak v1 -----------------------------------------------------------------
export const StreakV1 = Type.Object(
  {
    collection: Key,
    /** What a day of the streak is called, e.g. "workout", "day of journaling". Shown as "12 days". Optional. */
    label: Type.Optional(Type.String({ maxLength: 40 })),
    /** With `min`: a day counts only when this number field's total for the day reaches `min` (e.g. water ≥ 2000 ml). */
    field: Type.Optional(Key),
    min: Type.Optional(Type.Number({ minimum: 0 })),
    /** Added within v1 (optional): a white card (default) or one filled with the app's colour. */
    ...CARD_PROPS,
  },
  { additionalProperties: false, description: "The current and best run of consecutive days with an entry (or reaching a daily minimum), with the last 14 days as dots." },
);
export type StreakConfig = Static<typeof StreakV1>;

// ---- leaderboard v1 -------------------------------------------------------------
export const LeaderboardV1 = Type.Object(
  {
    collection: Key,
    /** The field to rank: a select or text field (a category, a person, a place). */
    groupBy: Key,
    aggregate: literals(METRIC_AGGREGATES),
    /** The number or currency field to aggregate. Required unless aggregate is count. */
    field: Type.Optional(Key),
    /** How many rows, at most 10. Default 5. */
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_LEADERS })),
    /** Only entries in this period. Default all. */
    period: Type.Optional(literals(LEADERBOARD_PERIODS)),
    /** Added within v1 (optional): a white card (default) or one filled with the app's colour. */
    ...CARD_PROPS,
  },
  { additionalProperties: false, description: "The top groups of a field ranked by an aggregate, largest first, with proportional bars." },
);
export type LeaderboardConfig = Static<typeof LeaderboardV1>;

// ---- summary_card: compare (additive keys of v1) ----------------------------------

/**
 * Optional keys added to summary_card@1 (additive, no version bump): spread into SummaryCardV1's properties.
 * `compare: "previous"` shows the change against the period before (last week, last month); ignored for "all".
 */
export const SUMMARY_COMPARE_PROPS = {
  compare: Type.Optional(Type.Literal("previous", { description: "Show the change against the previous period (not for period all)." })),
  goodDirection: Type.Optional(literals(DIRECTIONS, "Whether a rise is good (up, default: income, workouts) or bad (down: spending, weight).")),
};
export const SummaryCompare = Type.Object(SUMMARY_COMPARE_PROPS);
export type SummaryCompareConfig = Static<typeof SummaryCompare>;

// ---- lint ------------------------------------------------------------------------

type LintField = Pick<Field, "key" | "type">;
type LintCollection = { fields: LintField[] };

const NUMERIC = new Set(["number", "currency"]);

/** `need(key, label, types?)`: pushes an error when the field is missing, or not one of `types`. */
function fieldChecks(col: LintCollection, errors: string[]) {
  const byKey = new Map(col.fields.map((f) => [f.key, f]));
  return (key: string | undefined, label: string, types?: Set<string>, typeLabel?: string) => {
    if (!key) return;
    const f = byKey.get(key);
    if (!f) errors.push(`${label} references unknown field ${key}`);
    else if (types && !types.has(f.type)) errors.push(`${label} must be ${typeLabel} (${key} is ${f.type})`);
  };
}

/** Field and aggregate checks shared by goal and leaderboard. */
function aggregateChecks(cfg: { aggregate: string; field?: string }, col: LintCollection, errors: string[]) {
  const need = fieldChecks(col, errors);
  if (cfg.aggregate !== "count" && !cfg.field) errors.push(`field is required unless aggregate is count`);
  if (cfg.aggregate !== "count") need(cfg.field, "field", NUMERIC, "a number or currency field");
  else need(cfg.field, "field");
}

export function lintGoal(cfg: GoalConfig, col: LintCollection): string[] {
  const errors: string[] = [];
  aggregateChecks(cfg, col, errors);
  if (!(cfg.target > 0)) errors.push("target must be above 0");
  if (cfg.pace && cfg.period === "today") errors.push("pace needs period week, month or year");
  return errors;
}

export function lintStreak(cfg: StreakConfig, col: LintCollection): string[] {
  const errors: string[] = [];
  const need = fieldChecks(col, errors);
  if ((cfg.field == null) !== (cfg.min == null)) errors.push("field and min go together: set both, or neither");
  if (cfg.min != null && !(cfg.min > 0)) errors.push("min must be above 0");
  need(cfg.field, "field", NUMERIC, "a number or currency field");
  if (!col.fields.some((f) => f.type === "date" || f.type === "datetime")) errors.push("a streak needs a collection with a date or datetime field");
  return errors;
}

export function lintLeaderboard(cfg: LeaderboardConfig, col: LintCollection): string[] {
  const errors: string[] = [];
  aggregateChecks(cfg, col, errors);
  fieldChecks(col, errors)(cfg.groupBy, "groupBy", new Set(["select", "text"]), "a select or text field");
  return errors;
}

/** The new summary_card keys: a comparison needs a previous period. */
export function lintSummaryCompare(cfg: { period: string } & SummaryCompareConfig): string[] {
  return cfg.compare === "previous" && cfg.period === "all" ? ["compare previous needs a period other than all"] : [];
}

/** Every field key a metric component reads: removing any of them removes the component (dependents.ts). */
export function metricFieldKeys(type: string, config: Record<string, unknown>): string[] {
  switch (type) {
    case "goal":
    case "streak":
      return [config.field].filter((k): k is string => typeof k === "string");
    case "leaderboard":
      return [config.groupBy, config.field].filter((k): k is string => typeof k === "string");
    default:
      return [];
  }
}
