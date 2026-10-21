// Marking an entry done from a list (Home's to-do rows on the phone; the web may reuse it). Nothing here knows what
// "done" is called: the rule is data, an Upcoming card's `statusField` (a select) and `doneValue` (one of its choices,
// checked by the card's lint, registry/types/upcoming.ts). So bills turn "Paid", doses "Taken" and tasks "Done" by
// the same code, and a template made later works without a change here. Pure: no React, no network.
import type { FieldLike } from "../domain/dto";

/** What an Upcoming card's config says about finishing an entry (its other keys do not matter here). */
export type DoneConfig = { statusField?: string; doneValue?: string };

/** A table's rule for finishing an entry: which field to write, the value meaning done, and that value's own label. */
export type DoneRule = {
  /** The select field holding the entry's state. */
  field: string;
  /** The choice value that means finished. */
  value: string;
  /** That choice's label as the table names it ("Paid", "Taken", "Done"). */
  label: string;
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

/** Whether an entry with this status value is finished under the rule. */
export function isDone(rule: DoneRule, status: unknown): boolean {
  return status != null && String(status) === rule.value;
}

/** The values to write to finish an entry: its status field set to the done value, nothing else. */
export function donePatch(rule: DoneRule): Record<string, string> {
  return { [rule.field]: rule.value };
}

/** The values that take a finish back: the status the entry had before (null when it had none). */
export function undonePatch(rule: DoneRule, before: string | null | undefined): Record<string, string | null> {
  return { [rule.field]: before ?? null };
}

/** What a screen reader says for the control that finishes an entry: "Mark TNB Paid". */
export function markDoneLabel(rule: DoneRule, title: string): string {
  return `Mark ${title} ${rule.label}`;
}

/** What is said once it is finished: "TNB marked Paid". */
export function markedDoneText(rule: DoneRule, title: string): string {
  return `${title} marked ${rule.label}`;
}
