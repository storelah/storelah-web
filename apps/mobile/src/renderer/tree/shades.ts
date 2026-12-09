// Each category keeps its own shade whichever month is on show, by its value, never its place (`poc.html` v127
// CAT_SHADE, round 97): Food is always the lightest blue (ui/tokens.ts CATEGORY_SHADES, useCategoryShades), and "Other",
// or a category with no shade of its own, the icons' grey of the scheme drawn (`quiet`, `--ink-3i`).
import type { CategoryShades } from "@/ui/tokens";

import type { Collection } from "../views/view";

export type Choice = { value: string; label: string };

/** The shade of the category a read labels `label`: its choice's value looked up in `shades`, else `quiet`. */
export function shadeFor(label: string, choices: readonly Choice[], shades: CategoryShades, quiet: string): string {
  const { value: key } = choices.find((c) => c.label === label) ?? {};
  return (key !== undefined && shades[key]) || quiet;
}

/** The choices of a read's group-by field, in the field's order. */
export function categoryChoices(
  col: Collection,
  config: { reads?: Record<string, unknown> },
  series: string,
): Choice[] {
  const read = config.reads?.[series.replace(/^\$read\./, "")] as { groupBy?: { field?: string } } | undefined;
  const field = col.fields.find((f) => f.key === read?.groupBy?.field);
  return (field?.options as { choices?: Choice[] } | undefined)?.choices ?? [];
}
