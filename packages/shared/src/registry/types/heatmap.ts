/** heatmap: when things happen, as a year of days or a weekday by hour grid, shaded by count or total. */
import { Type, type Static } from "@sinclair/typebox";
import { CARD_PROPS } from "../card";
import { ascending, DATED, defineComponent, Key, lintKit } from "../module";
import { HEAT_SHADES } from "../vocab";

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

export const heatmap = defineComponent({
  type: "heatmap",
  schema: HeatmapV1,
  label: "Heatmap",
  guidance: "consistency over a year (layout year), or when in the week things happen (layout weekday_hour)",
  tile: (cfg) => ({ size: cfg.layout === "year" ? "l" : "m" }),
  lint: (cfg, col) => {
    const { errors, need, aggregate } = lintKit(col);
    if (cfg.layout === "weekday_hour") need(cfg.dateField, "dateField", ["datetime"], "a datetime field for layout weekday_hour (a date has no hour)");
    else need(cfg.dateField, "dateField", DATED, "a date or datetime field");
    if (!ascending(cfg.thresholds)) errors.push("thresholds must be ascending");
    aggregate(cfg.aggregate, cfg.field);
    return errors;
  },
  fieldKeys: (cfg) => [cfg.dateField, cfg.field],
});
