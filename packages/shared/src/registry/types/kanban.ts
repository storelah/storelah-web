/** kanban: a read-only status board, one column per choice of a select (or boolean). */
import { Type, type Static } from "@sinclair/typebox";
import { CARD_PROPS } from "../card";
import { DATED, defineComponent, GROUPABLE, Key, lintKit, NUMERIC, omit } from "../module";

export const KanbanV1 = Type.Object(
  {
    collection: Key,
    /** A select (or boolean) field: one column per choice, in choice order, with its count. */
    groupField: Key,
    /** The card's title line. */
    titleField: Key,
    /** Optional second line on each card (a client, a category). */
    subtitleField: Type.Optional(Key),
    /** Optional number or currency field shown on each card (a deal's value). */
    amountField: Type.Optional(Key),
    /** Optional number or currency field summed in each column header (pipeline value per stage). */
    sumField: Type.Optional(Key),
    /** Optional date or datetime field shown on each card (due date). */
    dateField: Type.Optional(Key),
    /** newest (default): latest entries on top. date_asc: soonest by the collection's date on top. */
    order: Type.Optional(Type.Union([Type.Literal("newest"), Type.Literal("date_asc")])),
    /** Cards drawn per column, at most 10 (the column header still counts all). Default 5. */
    perColumn: Type.Optional(Type.Integer({ minimum: 1, maximum: 10 })),
    /** Added within v1 (optional): a white card (default) or one filled with the app's colour. */
    ...CARD_PROPS,
  },
  {
    additionalProperties: false,
    description:
      "A status board: one column per choice of a select field, with counts and the top cards of each. For a pipeline (leads, deals), a task board, orders by stage, job applications.",
  },
);
export type KanbanConfig = Static<typeof KanbanV1>;

export const KANBAN_DEFAULTS = { perColumn: 5 } as const;

const OPTIONAL = ["subtitleField", "amountField", "sumField", "dateField"] as const;

export const kanban = defineComponent({
  type: "kanban",
  schema: KanbanV1,
  label: "Board",
  guidance: "entries moving through the stages of a select, as a board",
  tile: { size: "l" },
  lint: (cfg, col) => {
    const { errors, need, choices } = lintKit(col);
    choices(need(cfg.groupField, "groupField", GROUPABLE), "groupField");
    need(cfg.titleField, "titleField");
    need(cfg.subtitleField, "subtitleField");
    need(cfg.amountField, "amountField", NUMERIC);
    need(cfg.sumField, "sumField", NUMERIC);
    need(cfg.dateField, "dateField", DATED);
    return errors;
  },
  fieldKeys: (cfg) => [cfg.groupField, cfg.titleField, ...OPTIONAL.map((k) => cfg[k])],
  // Built on its group and title fields; an optional field that goes is dropped from the config.
  onFieldRemoved: (cfg, key) => {
    if (cfg.groupField === key || cfg.titleField === key) return "remove";
    const drop = OPTIONAL.filter((k) => cfg[k] === key);
    return drop.length ? { update: omit(cfg, ...drop) } : "keep";
  },
});
