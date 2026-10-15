/** chart: an aggregate per bucket of a field, as bars, a line or a pie; bar and line may split by a select (`series`). */
import { Type, type Static } from "@sinclair/typebox";
import { CARD_PROPS } from "../card";
import { defineComponent, DATED, GROUPABLE, Key, lintKit, omit } from "../module";
import { AGGREGATES, BUCKETS } from "../vocab";

/**
 * Two optional keys added to chart@1 (additive, so no new version): `series` splits each bar or line by a select
 * field; `stack` says how bars of one bucket are drawn.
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

export const ChartV1 = Type.Object(
  {
    collection: Key,
    kind: Type.Union([Type.Literal("bar"), Type.Literal("line"), Type.Literal("pie")]),
    x: Type.Object(
      {
        field: Key,
        /** How to group the x field: raw value, or a date bucket for date fields. */
        bucket: Type.Union(BUCKETS.map((b) => Type.Literal(b))),
      },
      { additionalProperties: false },
    ),
    y: Type.Object(
      {
        aggregate: Type.Union(AGGREGATES.map((a) => Type.Literal(a))),
        /** Required unless aggregate is count. */
        field: Type.Optional(Key),
      },
      { additionalProperties: false },
    ),
    /** Added within v1 (optional): split bars / lines by a select, stacked or grouped. */
    ...ChartSeriesProps,
    /** Added within v1 (optional): a white card (default) or one filled with the app's colour. */
    ...CARD_PROPS,
  },
  { additionalProperties: false, description: "A chart aggregating records of a collection." },
);
export type ChartConfig = Static<typeof ChartV1>;
/** The chart keys that split it into series (part of ChartConfig). */
export type ChartSeriesOptions = Pick<ChartConfig, "series" | "stack">;

export const chart = defineComponent({
  type: "chart",
  schema: ChartV1,
  label: "Chart",
  guidance: "a comparison or a trend; with series, a trend split by a select",
  lint: (cfg, col) => {
    const { errors, need, aggregate } = lintKit(col);
    const x = need(cfg.x.field, "x");
    if (x && cfg.x.bucket !== "value" && !(DATED as readonly string[]).includes(x.type)) errors.push(`x.bucket ${cfg.x.bucket} needs a date field`);
    aggregate(cfg.y.aggregate, cfg.y.field, "y.field");
    need(cfg.series, "series", GROUPABLE, "a select (or boolean) field");
    if (cfg.series && cfg.kind === "pie") errors.push("series is only for bar and line charts");
    if (cfg.stack && (!cfg.series || cfg.kind !== "bar")) errors.push("stack is only for a bar chart with series");
    return errors;
  },
  fieldKeys: (cfg) => [cfg.x.field, cfg.y.field, cfg.series],
  onFieldRemoved: (cfg, key) => {
    if (cfg.x.field === key || cfg.y.field === key) return "remove";
    // Split by the removed field: the chart keeps working as a single series.
    if (cfg.series === key) return { update: omit(cfg, "series", "stack") };
    return "keep";
  },
});
