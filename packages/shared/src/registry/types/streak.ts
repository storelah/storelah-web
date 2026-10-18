/** streak: the current and best run of consecutive days with an entry (or reaching a daily minimum). */
import { Type, type Static } from "@sinclair/typebox";
import { CARD_PROPS } from "../card";
import { DATED, defineComponent, Key, lintKit, lintOnly, NUMERIC, ONLY_PROPS } from "../module";

export const StreakV1 = Type.Object(
  {
    collection: Key,
    /** What a counted day is called, e.g. "workout day" ("12 workout days"), "day at 2 L" ("12 days at 2 L"). Optional. */
    label: Type.Optional(Type.String({ maxLength: 40 })),
    /** With `min`: a day counts only when this number field's total for the day reaches `min` (e.g. water ≥ 2000 ml). */
    field: Type.Optional(Key),
    min: Type.Optional(Type.Number({ minimum: 0 })),
    /** Added within v1 (optional): only days with this kind of entry count (a select or boolean field's values). */
    ...ONLY_PROPS,
    /** Added within v1 (optional): a white card (default) or one filled with the app's colour. */
    ...CARD_PROPS,
  },
  { additionalProperties: false, description: "The current and best run of consecutive days with an entry (or reaching a daily minimum), with the last 14 days as dots." },
);
export type StreakConfig = Static<typeof StreakV1>;

export const streak = defineComponent({
  type: "streak",
  schema: StreakV1,
  label: "Streak",
  guidance: "showing up every day: the current and best run of days; card \"color\" when the habit is the point of the app",
  tile: { size: "s", fit: 260 },
  lint: (cfg, col) => {
    const kit = lintKit(col);
    const { errors, need } = kit;
    if ((cfg.field == null) !== (cfg.min == null)) errors.push("field and min go together: set both, or neither");
    if (cfg.min != null && !(cfg.min > 0)) errors.push("min must be above 0");
    need(cfg.field, "field", NUMERIC, "a number or currency field");
    lintOnly(kit, cfg.only, cfg.label, col);
    if (!col.fields.some((f) => (DATED as readonly string[]).includes(f.type))) errors.push("a streak needs a collection with a date or datetime field");
    return errors;
  },
  fieldKeys: (cfg) => [cfg.field, cfg.only?.field],
});
