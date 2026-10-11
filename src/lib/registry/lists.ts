/**
 * List and filtering components: `upcoming` (what is due or late), `kanban` (a read-only status board) and
 * `filter_chips` (page filter chips over one select or boolean field). Flat schemas (no recursion, no nested
 * unions), so the builder model can fill them in one pass.
 *
 * Each schema has a lint: the cross-reference checks a JSON Schema cannot express (the fields exist, with the
 * right types). Shared by the app builder's lintBlueprint and anything else that checks a config against a
 * collection.
 */
import { Type, type Static } from "@sinclair/typebox";
import { CARD_PROPS } from "./card";

const Key = Type.String({ minLength: 1, maxLength: 64, pattern: "^[a-z][a-z0-9_]*$" });
const ChoiceValue = Type.String({ minLength: 1, maxLength: 40 });

// ---- upcoming v1 ---------------------------------------------------------------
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

// ---- kanban v1 -----------------------------------------------------------------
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

// ---- filter_chips v1 ----------------------------------------------------------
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

export type UpcomingConfig = Static<typeof UpcomingV1>;
export type KanbanConfig = Static<typeof KanbanV1>;
export type FilterChipsConfig = Static<typeof FilterChipsV1>;

/** Defaults the renderers and loaders share. */
export const UPCOMING_DEFAULTS = { overdueDays: 30, limit: 8 } as const;
export const KANBAN_DEFAULTS = { perColumn: 5 } as const;

// ---- lints ---------------------------------------------------------------------

/** What a lint needs of a collection: a blueprint collection and a CollectionWithFields both fit. */
export type LintCollection = { fields: { key: string; type: string; options: { choices?: { value: string }[] } }[] };

const DATE = ["date", "datetime"];
const NUMERIC = ["number", "currency"];

function checker(collection: LintCollection) {
  const errors: string[] = [];
  const byKey = new Map(collection.fields.map((f) => [f.key, f]));
  /** The field must exist and, with `types`, be one of them. Returns it when it is fine. */
  const need = (key: string | undefined, label: string, types?: string[]) => {
    if (!key) return undefined;
    const f = byKey.get(key);
    if (!f) {
      errors.push(`${label} references unknown field ${key}`);
      return undefined;
    }
    if (types && !types.includes(f.type)) {
      errors.push(`${label} must be a ${types.join(" or ")} field, ${key} is ${f.type}`);
      return undefined;
    }
    return f;
  };
  return { errors, need };
}

export function lintUpcoming(config: UpcomingConfig, collection: LintCollection): string[] {
  const { errors, need } = checker(collection);
  need(config.dateField, "dateField", DATE);
  need(config.titleField, "titleField");
  need(config.subtitleField, "subtitleField");
  const status = need(config.statusField, "statusField", ["select"]);
  if (config.doneValue != null && !config.statusField) errors.push("doneValue needs statusField");
  if (status && config.doneValue != null && !(status.options.choices ?? []).some((c) => c.value === config.doneValue)) {
    errors.push(`doneValue ${config.doneValue} is not a choice of ${status.key}`);
  }
  return errors;
}

export function lintKanban(config: KanbanConfig, collection: LintCollection): string[] {
  const { errors, need } = checker(collection);
  const group = need(config.groupField, "groupField", ["select", "boolean"]);
  if (group?.type === "select" && (group.options.choices ?? []).length < 2) errors.push(`groupField ${group.key} needs at least 2 choices`);
  need(config.titleField, "titleField");
  need(config.subtitleField, "subtitleField");
  need(config.amountField, "amountField", NUMERIC);
  need(config.sumField, "sumField", NUMERIC);
  need(config.dateField, "dateField", DATE);
  return errors;
}

export function lintFilterChips(config: FilterChipsConfig, collection: LintCollection): string[] {
  const { errors, need } = checker(collection);
  const f = need(config.field, "field", ["select", "boolean"]);
  if (f?.type === "select" && (f.options.choices ?? []).length < 2) errors.push(`field ${f.key} needs at least 2 choices`);
  return errors;
}

/** The field keys a list component reads: a component whose field is removed cannot keep working (dependents.ts). */
export function listFieldKeys(type: ListType, config: Record<string, unknown>): { required: string[]; optional: string[] } {
  const c = config as Partial<UpcomingConfig & KanbanConfig & FilterChipsConfig>;
  const keys = (...k: (string | undefined)[]) => k.filter((x): x is string => !!x);
  if (type === "upcoming") return { required: keys(c.dateField, c.titleField), optional: keys(c.subtitleField, c.statusField) };
  if (type === "kanban") return { required: keys(c.groupField, c.titleField), optional: keys(c.subtitleField, c.amountField, c.sumField, c.dateField) };
  return { required: keys(c.field), optional: [] };
}

export type ListType = "upcoming" | "kanban" | "filter_chips";

/**
 * What removing a field does to a list component: nothing ("keep"), the component goes ("remove": it reads the field
 * it is built on), or its config without the optional field (dropping a status also drops its doneValue).
 */
export function listFieldRemoval(type: ListType, config: Record<string, unknown>, fieldKey: string): "keep" | "remove" | Record<string, unknown> {
  const { required, optional } = listFieldKeys(type, config);
  if (required.includes(fieldKey)) return "remove";
  if (!optional.includes(fieldKey)) return "keep";
  const drop = new Set(Object.entries(config).filter(([, v]) => v === fieldKey).map(([k]) => k));
  if (drop.has("statusField")) drop.add("doneValue");
  return Object.fromEntries(Object.entries(config).filter(([k]) => !drop.has(k)));
}
