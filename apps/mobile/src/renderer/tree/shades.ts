// Each category keeps its shade whichever month is on show (`poc.html` CAT_SHADE): by its place among the field's
// choices in the app's chart scale (AppLook `scale`), and "Other" quiet.
import { COLORS } from "@/ui/tokens";

import type { Collection } from "../views/view";

export function shadeFor(label: string, labels: readonly string[], scale: readonly string[]): string {
  if (label === "Other") return COLORS.ink3;
  const at = labels.indexOf(label);
  return at < 0 ? COLORS.ink3 : scale[at % scale.length];
}

/** The choice labels of a read's group-by field, in the field's order. */
export function choiceLabels(col: Collection, config: { reads?: Record<string, unknown> }, series: string): string[] {
  const read = config.reads?.[series.replace(/^\$read\./, "")] as { groupBy?: { field?: string } } | undefined;
  const field = col.fields.find((f) => f.key === read?.groupBy?.field);
  const choices = (field?.options as { choices?: { label: string }[] } | undefined)?.choices ?? [];
  return choices.map((c) => c.label);
}
