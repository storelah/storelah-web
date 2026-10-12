/** funnel: how many entries (or how much) reach each stage of a select, in choice order. */
import { Type, type Static } from "@sinclair/typebox";
import { CARD_PROPS } from "../card";
import { defineComponent, Key, lintKit } from "../module";
import { PERIODS } from "../vocab";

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

export const funnel = defineComponent({
  type: "funnel",
  schema: FunnelV1,
  label: "Funnel",
  guidance: "how many entries reach each stage of a select, in order",
  lint: (cfg, col) => {
    const { errors, need, aggregate, choices } = lintKit(col);
    choices(need(cfg.stage, "stage", ["select"], "a select field (its choices are the stages)"), "stage");
    aggregate(cfg.aggregate, cfg.field);
    return errors;
  },
  fieldKeys: (cfg) => [cfg.stage, cfg.field],
});
