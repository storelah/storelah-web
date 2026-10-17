/** burndown: spending against a budget over a week, a month or a fixed span, beside an even-pace line. */
import { Type, type Static } from "@sinclair/typebox";
import { CARD_PROPS } from "../card";
import { addLocalDays } from "../../format";
import { MAX_DAY_SPAN } from "../../records/shape";
import { DATED, defineComponent, Key, lintKit, literals, NUMERIC } from "../module";

/** How the even-pace (reference) line is drawn: dashed reads as a target, not data. */
export const PACE_STYLES = ["dashed", "solid"] as const;

const Day = Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "A local day, YYYY-MM-DD." });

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
    /** Added within v1 (optional): how the even-pace line is drawn. */
    paceStyle: Type.Optional(literals(PACE_STYLES, "dashed (default): the even-pace line reads as a target. solid: a plain line.")),
    /** Added within v1 (optional): a white card (default) or one filled with the app's colour. */
    ...CARD_PROPS,
  },
  {
    additionalProperties: false,
    description: "Spending against a budget: the running total over the period beside an even-pace line (dashed by default) from 0 to the budget, with what is left.",
  },
);
export type BurndownConfig = Static<typeof BurndownV1>;

export const burndown = defineComponent({
  type: "burndown",
  schema: BurndownV1,
  label: "Budget burndown",
  guidance: "a spending cap for this week, this month or a trip: what is left and whether the pace overshoots; card \"color\" when the cap is the headline",
  lint: (cfg, col) => {
    const { errors, need } = lintKit(col);
    need(cfg.field, "field", NUMERIC, "a number or currency field");
    need(cfg.dateField, "dateField", DATED, "a date or datetime field");
    if (!(cfg.budget > 0)) errors.push("budget must be above 0");
    const span = cfg.from !== undefined || cfg.to !== undefined;
    if (cfg.period && span) errors.push("give either period or from and to, not both");
    else if (!cfg.period && !(cfg.from && cfg.to)) errors.push("give period (week or month), or both from and to");
    else if (cfg.from && cfg.to && cfg.to < cfg.from) errors.push("to must not be before from");
    // The day loader reads at most MAX_DAY_SPAN days: a longer span would be cut silently.
    else if (cfg.from && cfg.to && addLocalDays(cfg.from, MAX_DAY_SPAN) <= cfg.to) errors.push(`from and to may span at most ${MAX_DAY_SPAN} days`);
    return errors;
  },
  fieldKeys: (cfg) => [cfg.field, cfg.dateField],
});
