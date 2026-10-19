/** leaderboard: the top groups of a field ranked by an aggregate, largest first. */
import { Type, type Static } from "@sinclair/typebox";
import { CARD_PROPS } from "../card";
import { defineComponent, Key, lintKit, literals } from "../module";
import { METRIC_AGGREGATES } from "./goal";

/** Periods a leaderboard may cover ("all" = every entry). */
export const LEADERBOARD_PERIODS = ["today", "week", "month", "year", "all"] as const;
/** Most rows a leaderboard shows. */
export const MAX_LEADERS = 10;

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

export const leaderboard = defineComponent({
  type: "leaderboard",
  schema: LeaderboardV1,
  label: "Leaderboard",
  guidance: "a ranking: where the money goes, the most trained group, the best sellers",
  lint: (cfg, col) => {
    const { errors, need, aggregate } = lintKit(col);
    aggregate(cfg.aggregate, cfg.field);
    need(cfg.groupBy, "groupBy", ["select", "text", "location"], "a select, text or place field");
    return errors;
  },
  fieldKeys: (cfg) => [cfg.groupBy, cfg.field],
});
