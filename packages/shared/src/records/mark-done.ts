// Marking an entry done from a list (Home's to-do rows on the phone, a template widget's tick; the web may reuse it).
// Nothing here knows what "done" is called: the rule is data, either an Upcoming card's `statusField` (a select) and
// `doneValue` (one of its choices, checked by the card's lint, registry/types/upcoming.ts), or a widget's `doneField`
// (a boolean) and `doneAtField` (when it was done, checked by the widget's lint, registry/types/widget.ts). So bills
// turn "Paid", doses "Taken" and tasks "Done" by the same code, and a template made later works without a change
// here. Every write that finishes or reopens an entry is donePatch or undonePatch. Pure: no React, no network.
import { APP_TZ, localIso } from "../clock";
import type { FieldLike } from "../domain/dto";

/** What an Upcoming card's config says about finishing an entry (its other keys do not matter here). */
export type DoneConfig = { statusField?: string; doneValue?: string };

/** What a widget's config says about ticking a to-do off (its other keys do not matter here). */
export type FlagConfig = { doneField?: string; doneAtField?: string };

/** A table's rule for finishing an entry: which field to write, the value meaning done, and that value's own label. */
export type DoneRule = {
  /** The field holding the entry's state: a select (an Upcoming card's status) or a boolean (a widget's done flag). */
  field: string;
  /** The value that means finished: a choice of the select, or true for a flag. */
  value: string | true;
  /** How the table names finished ("Paid", "Taken", "Done"). */
  label: string;
  /** With a flag: the date or datetime field that says when it was done, written with it and cleared when reopened. */
  atField?: string;
  /** What `atField` holds: a datetime (the default) or a date, which takes only the day of the moment it was done. */
  atType?: "date" | "datetime";
};

/**
 * The rule a card's config gives on a table's fields, or null when the table cannot mark entries done: no status
 * field or done value, a status field that is not a select on this table, or a done value that is not one of its
 * choices (a config the lint would refuse, or a field changed since).
 */
export function doneRule(
  config: DoneConfig,
  fields: readonly Pick<FieldLike, "key" | "type" | "options">[],
): DoneRule | null {
  const { statusField, doneValue } = config;
  if (!statusField || doneValue == null || doneValue === "") return null;
  const field = fields.find((f) => f.key === statusField);
  if (!field || field.type !== "select") return null;
  const choice = (field.options.choices ?? []).find((c) => c.value === doneValue);
  if (!choice) return null;
  return { field: field.key, value: choice.value, label: choice.label || choice.value };
}

/**
 * The rule a widget's config gives (an open_items or item_board to-do list): its done flag, and when, if it names a
 * field for that, typed by the table's `fields` (a date field takes the day only; without them, a datetime). Null without
 * a doneField (the widget's lint has checked the fields' types).
 */
export function flagRule(config: FlagConfig, fields: readonly { key: string; type: string }[] = []): DoneRule | null {
  if (!config.doneField) return null;
  const atType = fields.find((f) => f.key === config.doneAtField)?.type === "date" ? "date" : "datetime";
  return {
    field: config.doneField,
    value: true,
    label: "Done",
    ...(config.doneAtField ? { atField: config.doneAtField, atType } : {}),
  };
}

/**
 * When an entry is finished, as a done-at field stores it: the app's local ISO form with its offset
 * ("2026-10-21T22:45:44+08:00"), as the capture pipeline writes a datetime (clock.ts localIso in APP_TZ), so every
 * stored done-at reads the same way whichever client ticked it.
 */
export function doneAtNow(at: Date = new Date()): string {
  return localIso(APP_TZ, at);
}

/** Whether an entry with this status value is finished under the rule. */
export function isDone(rule: DoneRule, status: unknown): boolean {
  return status != null && String(status) === String(rule.value);
}

type Patch = Record<string, string | boolean | null>;

/**
 * The values to write to finish an entry: its status field set to the done value and, for a flag with an `atField`,
 * when (`at`, doneAtNow()'s local ISO form; the server's clock is not asked): the whole moment for a datetime field, its
 * day ("2026-10-21") for a date field. Nothing else.
 */
export function donePatch(rule: DoneRule, at?: string): Patch {
  if (!rule.atField) return { [rule.field]: rule.value };
  const when = at == null ? null : rule.atType === "date" ? at.slice(0, 10) : at;
  return { [rule.field]: rule.value, [rule.atField]: when };
}

/**
 * The values that take a finish back: the status the entry had before (null when it had none), or for a flag, false
 * with its `atField` cleared.
 */
export function undonePatch(rule: DoneRule, before?: string | null): Patch {
  if (rule.value === true) return { [rule.field]: false, ...(rule.atField ? { [rule.atField]: null } : {}) };
  return { [rule.field]: before ?? null };
}

/**
 * How a patch of a flag rule (a widget's done flag) leaves the to-do's rows in a widget's data: done, and when (the
 * at-field's value it writes, else null). Undefined for a select rule (an Upcoming card's status), whose rows a widget
 * does not list. What a change sends as its `item`, so every cached widget shows it at once.
 */
export function flagItem(rule: DoneRule, patch: Patch): { done: boolean; doneAt: string | null } | undefined {
  if (rule.value !== true) return undefined;
  const at = rule.atField ? patch[rule.atField] : null;
  return { done: patch[rule.field] === true, doneAt: typeof at === "string" ? at : null };
}

/** What a screen reader says for the control that finishes an entry: "Mark TNB Paid". */
export function markDoneLabel(rule: DoneRule, title: string): string {
  return `Mark ${title} ${rule.label}`;
}

/** What is said once it is finished: "TNB marked Paid". */
export function markedDoneText(rule: DoneRule, title: string): string {
  return `${title} marked ${rule.label}`;
}

/** What a screen reader says while a tick's ring runs, before it is saved: "Marking Paid, tap to cancel". */
export function markingLabel(rule: DoneRule): string {
  return `Marking ${rule.label}, tap to cancel`;
}
