/**
 * heatmap: when things happen, as a year of days or a weekday by hour grid, shaded by count or total. With `also`, the
 * entries of more tables of the same app count into the same cells (a Gym app's runs and gym sessions, as exercise per day).
 */
import { Type, type Static } from "@sinclair/typebox";
import { CARD_PROPS } from "../card";
import { ascending, DATED, defineComponent, Key, lintKit } from "../module";
import { HEAT_SHADES } from "../vocab";

/** The most extra collections one heatmap counts. */
export const HEATMAP_MAX_ALSO = 3;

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
    /**
     * Added within v1 (optional): more collections of the same app counted into the same cells, each by its own date
     * field. Count only: a total would add up different fields.
     */
    also: Type.Optional(
      Type.Array(Type.Object({ collection: Key, dateField: Key }, { additionalProperties: false }), {
        minItems: 1,
        maxItems: HEATMAP_MAX_ALSO,
        description:
          "Optional. More collections of the same app whose entries count into the same cells, each by its own date field (aggregate count only), e.g. runs and gym sessions as exercise per day.",
      }),
    ),
    /** Added within v1 (optional): a white card (default) or one filled with the app's colour. */
    ...CARD_PROPS,
  },
  { additionalProperties: false, description: "A heatmap of when things happen: cells shaded darker for more entries or a larger total." },
);
export type HeatmapConfig = Static<typeof HeatmapV1>;

/** The date field a heatmap needs for its layout, as a lint `need` reads it. */
const dateNeed = (layout: HeatmapConfig["layout"]): [readonly string[], string] =>
  layout === "weekday_hour" ? [["datetime"], "a datetime field for layout weekday_hour (a date has no hour)"] : [DATED, "a date or datetime field"];

export const heatmap = defineComponent({
  type: "heatmap",
  schema: HeatmapV1,
  label: "Heatmap",
  guidance: "consistency over a year (layout year), or when in the week things happen (layout weekday_hour); `also` counts several tables' entries together",
  tile: (cfg) => ({ size: cfg.layout === "year" ? "l" : "m" }),
  lint: (cfg, col) => {
    const { errors, need, aggregate } = lintKit(col);
    need(cfg.dateField, "dateField", ...dateNeed(cfg.layout));
    if (!ascending(cfg.thresholds)) errors.push("thresholds must be ascending");
    aggregate(cfg.aggregate, cfg.field);
    if (cfg.also && cfg.aggregate !== "count") errors.push("also counts entries of more collections: aggregate must be count");
    return errors;
  },
  lintRelated: (cfg, collections) => {
    const errors: string[] = [];
    const seen = new Set([cfg.collection]);
    (cfg.also ?? []).forEach((other, i) => {
      const where = `also[${i}]`;
      if (seen.has(other.collection)) return void errors.push(`${where}: collection ${other.collection} is counted twice`);
      seen.add(other.collection);
      const col = collections.get(other.collection);
      if (!col) return void errors.push(`${where}: unknown collection ${other.collection}`);
      const kit = lintKit(col);
      kit.need(other.dateField, `${where}.dateField`, ...dateNeed(cfg.layout));
      errors.push(...kit.errors);
    });
    return errors;
  },
  onRelatedFieldRemoved: (cfg, collection, fieldKey) => {
    if (!cfg.also) return "keep";
    const also = cfg.also.filter((o) => !(o.collection === collection && o.dateField === fieldKey));
    if (also.length === cfg.also.length) return "keep";
    const rest = { ...cfg };
    delete rest.also;
    return { update: also.length ? { ...rest, also } : rest };
  },
  fieldKeys: (cfg) => [cfg.dateField, cfg.field],
});
