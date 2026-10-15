/** upcoming: what is due next and what is late, by a date field, soonest first. */
import { Type, type Static } from "@sinclair/typebox";
import { CARD_PROPS } from "../card";
import { DATED, defineComponent, Key, lintKit, omit } from "../module";

const ChoiceValue = Type.String({ minLength: 1, maxLength: 40 });

export const UpcomingV1 = Type.Object(
  {
    collection: Key,
    /** A date or datetime field: what the entry is due on. */
    dateField: Key,
    /** Any field: the line each entry is listed by (a task name, a bill's payee). */
    titleField: Key,
    /** Optional second line: a number or currency field (the amount due), a select (the category) or text. */
    subtitleField: Type.Optional(Key),
    /** Optional select field holding the entry's state. With doneValue, finished entries are hidden. */
    statusField: Type.Optional(Key),
    /** A choice value of statusField that means finished (paid, done, cancelled). Entries with it are left out. */
    doneValue: Type.Optional(ChoiceValue),
    /** How many days back an unfinished entry still shows as overdue. 0 shows from today only. Default 30. */
    overdueDays: Type.Optional(Type.Integer({ minimum: 0, maximum: 365 })),
    /** Most entries listed, at most 20. Default 8. */
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 20 })),
    /** Added within v1 (optional): a white card (default) or one filled with the app's colour. */
    ...CARD_PROPS,
  },
  {
    additionalProperties: false,
    description:
      "What is due next and what is late: entries ordered by a date field, soonest first, overdue ones flagged. For to-dos, bills and invoices, renewals, appointments, a content calendar.",
  },
);
export type UpcomingConfig = Static<typeof UpcomingV1>;

/** Defaults the renderer and loaders share. */
export const UPCOMING_DEFAULTS = { overdueDays: 30, limit: 8 } as const;

export const upcoming = defineComponent({
  type: "upcoming",
  schema: UpcomingV1,
  label: "Upcoming",
  guidance: "things due on a date: what is late, what is next",
  lint: (cfg, col) => {
    const { errors, need } = lintKit(col);
    need(cfg.dateField, "dateField", DATED);
    need(cfg.titleField, "titleField");
    need(cfg.subtitleField, "subtitleField");
    const status = need(cfg.statusField, "statusField", ["select"]);
    if (cfg.doneValue != null && !cfg.statusField) errors.push("doneValue needs statusField");
    if (status && cfg.doneValue != null && !(status.options?.choices ?? []).some((c) => c.value === cfg.doneValue)) {
      errors.push(`doneValue ${cfg.doneValue} is not a choice of ${status.key}`);
    }
    return errors;
  },
  fieldKeys: (cfg) => [cfg.dateField, cfg.titleField, cfg.subtitleField, cfg.statusField],
  // Built on its date and title: without either it goes. A removed subtitle or status is dropped (the status with its doneValue).
  onFieldRemoved: (cfg, key) => {
    if (cfg.dateField === key || cfg.titleField === key) return "remove";
    if (cfg.statusField === key) return { update: omit(cfg, "statusField", "doneValue", ...(cfg.subtitleField === key ? ["subtitleField"] : [])) };
    if (cfg.subtitleField === key) return { update: omit(cfg, "subtitleField") };
    return "keep";
  },
});
