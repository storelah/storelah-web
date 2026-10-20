/** goal: one aggregate over a period against a target to reach (up) or a limit to stay under (down). */
import { Type, type Static } from "@sinclair/typebox";
import { CARD_PROPS } from "../card";
import { defineComponent, Key, lintKit, lintOnly, literals, ONLY_PROPS } from "../module";
import { DIRECTIONS } from "./summary_card";

/** Aggregates a goal or leaderboard may use (min / max make no sense against a target or as a ranking). */
export const METRIC_AGGREGATES = ["count", "sum", "avg"] as const;
/** Periods a goal may cover: a target is always for a stretch of time, never "all time". */
export const GOAL_PERIODS = ["today", "week", "month", "year"] as const;
export const GOAL_STYLES = ["bar", "ring", "gauge"] as const;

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
    /** Added within v1 (optional): count only one kind of entry (a select or boolean field's values). */
    ...ONLY_PROPS,
    /** Added within v1 (optional): a white card (default) or one filled with the app's colour. */
    ...CARD_PROPS,
  },
  { additionalProperties: false, description: "Progress of one aggregate over a period towards a numeric target (or against a limit)." },
);
export type GoalConfig = Static<typeof GoalV1>;

export const goal = defineComponent({
  type: "goal",
  schema: GoalV1,
  label: "Goal",
  guidance: "a number to reach or stay under per day, week, month or year; card \"color\" when it is the page's headline",
  tile: { size: "s", fit: 240 },
  lint: (cfg, col) => {
    const kit = lintKit(col);
    const { errors, aggregate } = kit;
    aggregate(cfg.aggregate, cfg.field);
    lintOnly(kit, cfg.only, cfg.label, col);
    if (!(cfg.target > 0)) errors.push("target must be above 0");
    if (cfg.pace && cfg.period === "today") errors.push("pace needs period week, month or year");
    return errors;
  },
  fieldKeys: (cfg) => [cfg.field, cfg.only?.field],
});
