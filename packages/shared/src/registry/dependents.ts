/**
 * What happens to an app's components when a column is added or removed: each component's module decides
 * (`onFieldRemoved`, `onFieldAdded` in ./types/<type>.ts). Pure, so the Schema tab can preview the effect before the
 * user confirms and the server applies exactly the same plan.
 */
import { moduleFor } from "./components";

export type ComponentRef = { id: string; type: string; title: string; config: Record<string, unknown> };

export type FieldRemovalPlan = {
  /** Components that cannot work without the field (a chart of it, a total of it). They are deleted. */
  remove: ComponentRef[];
  /** Components that keep working once the field is dropped from their config. */
  update: { component: ComponentRef; config: Record<string, unknown> }[];
};

const onCollection = (component: ComponentRef, collectionKey: string) => (component.config as { collection?: string }).collection === collectionKey;

export function planFieldRemoval(components: ComponentRef[], collectionKey: string, fieldKey: string, remainingKeys: string[]): FieldRemovalPlan {
  const plan: FieldRemovalPlan = { remove: [], update: [] };
  for (const component of components) {
    const m = moduleFor(component.type);
    if (!m) continue;
    // A field of another collection it reads (a heatmap's `also`): the module decides too.
    const effect = onCollection(component, collectionKey)
      ? m.onFieldRemoved(component.config, fieldKey, remainingKeys)
      : m.onRelatedFieldRemoved(component.config, collectionKey, fieldKey);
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
