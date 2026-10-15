/** calendar: a month grid, as an agenda (each day's newest entries) or a heatmap (days shaded by how much). */
import { Type, type Static } from "@sinclair/typebox";
import { CARD_PROPS } from "../card";
import { ascending, DATED, defineComponent, Key, lintKit, NUMERIC } from "../module";
import { HEAT_SHADES } from "../vocab";

export const CalendarV1 = Type.Object(
  {
    collection: Key,
    dateField: Key,
    titleField: Key,
    /** Added within v1 (optional, default "agenda"), so older configs are unchanged. */
    style: Type.Optional(
      Type.Union([Type.Literal("agenda"), Type.Literal("heatmap")], {
        description:
          "agenda (default): each day shows its newest entries. heatmap: each day is shaded by how much happened, darker for more, with a legend; for habits, workouts or daily spending, where frequency or intensity matters more than what each entry was.",
      }),
    ),
    heat: Type.Optional(
      Type.Object(
        {
          /** count: entries per day. sum: the total of a numeric field per day. */
          aggregate: Type.Union([Type.Literal("count"), Type.Literal("sum")]),
          /** Required for sum: a number or currency field. */
          field: Type.Optional(Key),
          /** Lowest value of each shade, ascending, at most 4. Days below the first stay empty. Omitted: the month's highest day is split into quarters. */
          thresholds: Type.Optional(Type.Array(Type.Number({ minimum: 0 }), { minItems: 1, maxItems: HEAT_SHADES })),
        },
        { additionalProperties: false, description: "heatmap only: what shades a day." },
      ),
    ),
    /** Added within v1 (optional): a white card (default) or one filled with the app's colour. */
    ...CARD_PROPS,
  },
  { additionalProperties: false, description: "A month calendar placing records on the day of their date field." },
);
export type CalendarConfig = Static<typeof CalendarV1>;

export const calendar = defineComponent({
  type: "calendar",
  schema: CalendarV1,
  label: "Calendar",
  guidance:
    "a month of days: agenda for what is planned or done each day (meal plans, schedules), heatmap for this month's daily amounts against a ceiling",
  lint: (cfg, col) => {
    const { errors, need } = lintKit(col);
    need(cfg.dateField, "dateField", DATED, "a date or datetime field");
    need(cfg.titleField, "titleField");
    const heat = cfg.heat;
    if (heat && cfg.style !== "heatmap") errors.push("heat is only for style heatmap");
    if (heat?.aggregate === "sum") {
      if (!heat.field) errors.push("heat.field is required when heat.aggregate is sum");
      need(heat.field, "heat.field", NUMERIC, "a number or currency field");
    } else need(heat?.field, "heat.field");
    if (!ascending(heat?.thresholds)) errors.push("heat.thresholds must be ascending");
    return errors;
  },
  fieldKeys: (cfg) => [cfg.dateField, cfg.titleField, cfg.heat?.field],
});
