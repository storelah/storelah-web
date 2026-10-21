/**
 * What happens to an app's components when a column is added or removed: each component's module decides
 * (`onFieldRemoved`, `onFieldAdded` in ./types/<type>.ts). Pure, so the Schema tab can preview the effect before the
 * user confirms and the server applies exactly the same plan.
 */
import { moduleFor } from "./components";
import type { RemovalTypes } from "./module";

export type ComponentRef = { id: string; type: string; title: string; config: Record<string, unknown> };

export type FieldRemovalPlan = {
  /** Components that cannot work without the field (a chart of it, a total of it). They are deleted. */
  remove: ComponentRef[];
  /** Components that keep working once the field is dropped from their config. */
  update: { component: ComponentRef; config: Record<string, unknown> }[];
};

const onCollection = (component: ComponentRef, collectionKey: string) => (component.config as { collection?: string }).collection === collectionKey;

/**
 * `remaining` is the table's columns left, as keys or (better) as fields with their types, and `removedType` the removed
 * column's type: with both, a widget bucketing by the table's own date field goes once no date is left.
 */
export function planFieldRemoval(
  components: ComponentRef[],
  collectionKey: string,
  fieldKey: string,
  remaining: readonly (string | { key: string; type: string })[],
  removedType?: string,
): FieldRemovalPlan {
  const remainingKeys = remaining.map((f) => (typeof f === "string" ? f : f.key));
  const typed = remaining.every((f) => typeof f !== "string");
  const types: RemovalTypes | undefined =
    removedType && typed
      ? { removed: removedType, remaining: remaining.map((f) => (f as { type: string }).type) }
      : undefined;
  const plan: FieldRemovalPlan = { remove: [], update: [] };
  for (const component of components) {
    const m = moduleFor(component.type);
    if (!m) continue;
    // A field of another collection it reads (a heatmap's `also`): the module decides too.
    const effect = onCollection(component, collectionKey)
      ? m.onFieldRemoved(component.config, fieldKey, remainingKeys, types)
      : m.onRelatedFieldRemoved(component.config, collectionKey, fieldKey, types);
    if (effect === "remove") plan.remove.push(component);
    else if (effect !== "keep") plan.update.push({ component, config: effect.update as Record<string, unknown> });
  }
  return plan;
}

/** A new column shows up in every table of its collection, and in forms that list their fields explicitly. */
export function planFieldAddition(components: ComponentRef[], collectionKey: string, fieldKey: string): FieldRemovalPlan["update"] {
  const updates: FieldRemovalPlan["update"] = [];
  for (const component of components) {
    const config = onCollection(component, collectionKey) ? moduleFor(component.type)?.onFieldAdded(component.config, fieldKey) : null;
    if (config) updates.push({ component, config: config as Record<string, unknown> });
  }
  return updates;
}
