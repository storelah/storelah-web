/** Choices of a select or boolean field as chips or board columns, and grouped counts keyed back to stored values. */
import type { FieldLike } from "../domain/dto";
import type { SeriesPoint } from "../records/component-data";

/** A chip or a board column: a stored value and its label. */
export type Choice = { value: string; label: string };
/** Just what these functions read of a collection, so web rows and API DTOs both fit. */
export type ChoiceCollection = { fields: Pick<FieldLike, "key" | "label" | "type" | "options">[] };

const fieldOf = (col: ChoiceCollection, key: string | undefined) => (key ? col.fields.find((f) => f.key === key) : undefined);

/**
 * The choices of a select or boolean field as chips/columns: a select's choices in order; a boolean's Yes/No, named
 * after the field ("Paid" / "Not paid").
 */
export function choicesOf(col: ChoiceCollection, key: string): Choice[] {
  const field = fieldOf(col, key);
  if (!field) return [];
  if (field.type === "boolean") return [{ value: "true", label: field.label }, { value: "false", label: `Not ${field.label.toLowerCase()}` }];
  return (field.options.choices ?? []).map((c) => ({ value: c.value, label: c.label }));
}

/**
 * Series points (labelled by choice label, by seriesData) back to stored values. A boolean's buckets are its raw
 * "true"/"false"; an empty value is "(none)". `asFilter`: as a boolean filter
 * counts them, where "false" also matches an empty value.
 */
export function byValue(col: ChoiceCollection, key: string, points: SeriesPoint[], asFilter = false): Record<string, number> {
  const field = fieldOf(col, key);
  const valueOf = new Map((field?.options.choices ?? []).map((c) => [c.label, c.value]));
  const out: Record<string, number> = {};
  for (const p of points) {
    const v = valueOf.get(p.label) ?? p.label;
    out[v] = (out[v] ?? 0) + p.value;
  }
  if (asFilter && field?.type === "boolean" && out["(none)"]) {
    out.false = (out.false ?? 0) + out["(none)"];
    delete out["(none)"];
  }
  return out;
}
