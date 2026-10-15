/** filter_chips: chips over one select or boolean field that narrow every other card of the collection (`?f=`). */
import { Type, type Static } from "@sinclair/typebox";
import { defineComponent, GROUPABLE, Key, lintKit } from "../module";

export const FilterChipsV1 = Type.Object(
  {
    collection: Key,
    /** A select or boolean field. Its choices become the chips, after "All". */
    field: Key,
    /** Show how many entries each chip matches. Default true. */
    counts: Type.Optional(Type.Boolean()),
  },
  {
    additionalProperties: false,
    description:
      "A row of filter chips over one select or boolean field. Tapping chips narrows every other card on the same collection to the chosen values (several = either).",
  },
);
export type FilterChipsConfig = Static<typeof FilterChipsV1>;

export const filter_chips = defineComponent({
  type: "filter_chips",
  schema: FilterChipsV1,
  label: "Filter chips",
  guidance: "chips that narrow the other cards of a collection to some choices of one select",
  tile: { size: "l" },
  // The page rules (../rules.ts) add the builder's: a select of 3+ choices, 2+ other cards, one per collection.
  lint: (cfg, col) => {
    const { errors, need, choices } = lintKit(col);
    choices(need(cfg.field, "field", GROUPABLE), "field");
    return errors;
  },
  fieldKeys: (cfg) => [cfg.field],
});
