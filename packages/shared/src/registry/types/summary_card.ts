/** summary_card: one headline number over a period, optionally against the previous period. */
import { Type, type Static } from "@sinclair/typebox";
import { CARD_PROPS } from "../card";
import { defineComponent, Key, lintKit, lintOnly, literals, ONLY_PROPS } from "../module";
import { AGGREGATES, PERIODS } from "../vocab";

export const DIRECTIONS = ["up", "down"] as const;

/**
 * Optional keys added to summary_card@1 (additive, no version bump). `compare: "previous"` shows the change against
 * the period before (last week, last month); ignored for "all".
 */
export const SUMMARY_COMPARE_PROPS = {
  compare: Type.Optional(Type.Literal("previous", { description: "Show the change against the previous period (not for period all)." })),
  goodDirection: Type.Optional(literals(DIRECTIONS, "Whether a rise is good (up, default: income, workouts) or bad (down: spending, weight).")),
};
export const SummaryCompare = Type.Object(SUMMARY_COMPARE_PROPS);
export type SummaryCompareConfig = Static<typeof SummaryCompare>;

export const SummaryCardV1 = Type.Object(
  {
    collection: Key,
    label: Type.String({ maxLength: 60 }),
    aggregate: Type.Union(AGGREGATES.map((a) => Type.Literal(a))),
    field: Type.Optional(Key),
    period: Type.Union(PERIODS.map((p) => Type.Literal(p))),
    /** Added within v1 (optional): change against the previous period. */
    ...SUMMARY_COMPARE_PROPS,
    /** Added within v1 (optional): count only one kind of entry (a select or boolean field's values). */
    ...ONLY_PROPS,
    /** Added within v1 (optional): a white card (default) or one filled with the app's colour. */
    ...CARD_PROPS,
  },
  { additionalProperties: false, description: "A single headline number (total, count, average) over a period." },
);
export type SummaryCardConfig = Static<typeof SummaryCardV1>;

export const summary_card = defineComponent({
  type: "summary_card",
  schema: SummaryCardV1,
  label: "Summary card",
  guidance: "the one number they check, optionally with its change against the previous period; card \"color\" when it is the page's headline",
  tile: { size: "s", fit: 220 },
  lint: (cfg, col) => {
    const kit = lintKit(col);
    const { errors, aggregate } = kit;
    aggregate(cfg.aggregate, cfg.field);
    lintOnly(kit, cfg.only, cfg.label, col);
    if (cfg.compare === "previous" && cfg.period === "all") errors.push("compare previous needs a period other than all");
    return errors;
  },
  fieldKeys: (cfg) => [cfg.field, cfg.only?.field],
});
