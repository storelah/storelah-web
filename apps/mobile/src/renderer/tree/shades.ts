// Each category keeps its shade whichever month is on show (`poc.html` CAT_SHADE): by its place among the field's
// choices in the app's category shades (useCategoryScale: the chart scale, and in dark Expenses' mid-tones in light's
// order, round 80), and "Other" in `quiet`, the icons' grey of the scheme drawn (`--ink-3i`).
import type { Collection } from "../views/view";

export function shadeFor(label: string, labels: readonly string[], scale: readonly string[], quiet: string): string {
  if (label === "Other") return quiet;
  const at = labels.indexOf(label);
  return at < 0 ? quiet : scale[at % scale.length];
}

/** The choice labels of a read's group-by field, in the field's order. */
export function choiceLabels(col: Collection, config: { reads?: Record<string, unknown> }, series: string): string[] {
  const read = config.reads?.[series.replace(/^\$read\./, "")] as { groupBy?: { field?: string } } | undefined;
  const field = col.fields.find((f) => f.key === read?.groupBy?.field);
  const choices = (field?.options as { choices?: { label: string }[] } | undefined)?.choices ?? [];
  return choices.map((c) => c.label);
}
