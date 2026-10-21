// A template's widget cards across a build that adapts it (/build "Customise"): the design model writes only builder
// components (BlueprintSchema's BUILDER_TYPES), so the template's widgets are left out of the base it is given
// (withoutWidgets) and put back on the blueprint it answers with (carryWidgets), each fitted to the tables as they now
// are by the widget module's own rules, the same ones that run when a column is removed in the Schema tab:
//  - a widget on a collection the build dropped is left out;
//  - for each field it names that the collection no longer has, onFieldRemoved decides: left out (its measured field,
//    its date, a key its kind requires), or kept without that key (a trailing value, when a to-do was done, a detail
//    line);
//  - a `related` table or date that is gone is dropped (onRelatedFieldRemoved);
//  - whatever is left must still pass the component's lint on the new tables (a field whose type changed), else it is
//    left out.
// Pure: no React, no network.
import { moduleFor } from "../registry/components";
import { lintComponent } from "../registry/rules";
import type { Blueprint } from "./blueprint";

type Comp = { type: string; version: number; title: string; config: Record<string, unknown> };

const isWidget = (c: { type: string }) => c.type === "widget";

/** The template's components without its widgets: what the design model is given to adapt. */
export function withoutWidgets<C extends { type: string }>(components: readonly C[]): C[] {
  return components.filter((c) => !isWidget(c));
}

/** The template's widget titles, for the prompt to say they come back on their own. */
export function widgetTitles(components: readonly Comp[]): string[] {
  return components.filter(isWidget).map((c) => c.title);
}

/** One template widget fitted to the blueprint's tables, or null when it cannot draw on them. */
export function fitWidget(comp: Comp, bp: Pick<Blueprint, "collections">): Comp | null {
  const m = moduleFor(comp.type);
  if (!m) return null;
  const collections = new Map(bp.collections.map((c) => [c.key, c]));
  const own = collections.get(String(comp.config.collection ?? ""));
  if (!own) return null;
  let config = comp.config;
  // Fields of its own table that are gone.
  const has = new Set(own.fields.map((f) => f.key));
  for (const key of m.fieldKeys(config)) {
    if (!key || has.has(key)) continue;
    const effect = m.onFieldRemoved(config, key, [...has]);
    if (effect === "remove") return null;
    if (effect !== "keep") config = effect.update as Record<string, unknown>;
  }
  // A related table it reads, or that table's date, that is gone.
  const related = config.related as { collection?: string; dateField?: string } | undefined;
  if (related?.collection) {
    const other = collections.get(related.collection);
    if (!other) {
      config = { ...config };
      delete config.related;
    } else if (related.dateField && !other.fields.some((f) => f.key === related.dateField)) {
      const effect = m.onRelatedFieldRemoved(config, related.collection, related.dateField);
      if (effect === "remove") return null;
      if (effect !== "keep") config = effect.update as Record<string, unknown>;
    }
  }
  const fitted = { ...comp, config };
  return lintComponent(fitted, collections, comp.title).length === 0 ? fitted : null;
}

/**
 * The blueprint the model answered with, its template's widgets put back in front (in the template's order, as the
 * template draws them) wherever they still fit its tables (fitWidget).
 */
export function carryWidgets(bp: Blueprint, templateComponents: readonly Comp[]): Blueprint {
  const carried = templateComponents.filter(isWidget).flatMap((c) => {
    const fitted = fitWidget(c, bp);
    return fitted ? [fitted] : [];
  });
  if (carried.length === 0) return bp;
  return { ...bp, components: [...carried, ...bp.components] } as Blueprint;
}
