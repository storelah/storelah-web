/**
 * What happens to an app's components when a column is added or removed.
 * Pure, so the Schema tab can preview the effect before the user confirms and
 * the server applies exactly the same plan.
 */
import type { CalendarConfig, ChartConfig, FormConfig, SummaryCardConfig, TableConfig } from "./components";
import { burndownFieldKeys, funnelFieldKeys, heatmapFieldKeys, type BurndownConfig, type FunnelConfig, type HeatmapConfig } from "./charts";
import { customFieldKeys, type CustomConfig } from "./custom";
import { listFieldRemoval } from "./lists";
import { metricFieldKeys } from "./metrics";

export type ComponentRef = { id: string; type: string; title: string; config: Record<string, unknown> };

export type FieldRemovalPlan = {
  /** Components that cannot work without the field (a chart of it, a total of it). They are deleted. */
  remove: ComponentRef[];
  /** Components that keep working once the field is dropped from their config. */
  update: { component: ComponentRef; config: Record<string, unknown> }[];
};

const TABLE_MAX_COLUMNS = 20;

export function planFieldRemoval(components: ComponentRef[], collectionKey: string, fieldKey: string, remainingKeys: string[]): FieldRemovalPlan {
  const plan: FieldRemovalPlan = { remove: [], update: [] };
  for (const component of components) {
    if ((component.config as { collection?: string }).collection !== collectionKey) continue;
    switch (component.type) {
      case "form": {
        const cfg = component.config as FormConfig;
        if (!cfg.fields?.includes(fieldKey)) break;
        const fields = cfg.fields.filter((k) => k !== fieldKey);
        // An empty list would be an empty form; no list means "all fields".
        const rest = Object.fromEntries(Object.entries(cfg).filter(([k]) => k !== "fields"));
        plan.update.push({ component, config: fields.length ? { ...rest, fields } : rest });
        break;
      }
      case "table": {
        const cfg = component.config as TableConfig;
        const sortsByIt = cfg.sort?.field === fieldKey;
        if (!cfg.columns.includes(fieldKey) && !sortsByIt) break;
        const columns = cfg.columns.filter((k) => k !== fieldKey);
        const { sort, ...rest } = cfg;
        plan.update.push({
          component,
          config: { ...rest, columns: columns.length ? columns : remainingKeys.slice(0, TABLE_MAX_COLUMNS), ...(sort && !sortsByIt ? { sort } : {}) },
        });
        break;
      }
      case "chart": {
        const cfg = component.config as ChartConfig;
        if (cfg.x.field === fieldKey || cfg.y.field === fieldKey) plan.remove.push(component);
        else if (cfg.series === fieldKey) {
          // Split by the removed field: the chart keeps working as a single series.
          const rest = Object.fromEntries(Object.entries(cfg).filter(([k]) => k !== "series" && k !== "stack"));
          plan.update.push({ component, config: rest });
        }
        break;
      }
      case "funnel":
        if (funnelFieldKeys(component.config as FunnelConfig).includes(fieldKey)) plan.remove.push(component);
        break;
      case "heatmap":
        if (heatmapFieldKeys(component.config as HeatmapConfig).includes(fieldKey)) plan.remove.push(component);
        break;
      case "burndown":
        if (burndownFieldKeys(component.config as BurndownConfig).includes(fieldKey)) plan.remove.push(component);
        break;
      case "goal":
      case "streak":
      case "leaderboard":
        if (metricFieldKeys(component.type, component.config).includes(fieldKey)) plan.remove.push(component);
        break;
      case "upcoming":
      case "kanban":
      case "filter_chips": {
        const r = listFieldRemoval(component.type, component.config, fieldKey);
        if (r === "remove") plan.remove.push(component);
        else if (r !== "keep") plan.update.push({ component, config: r });
        break;
      }
      case "summary_card":
        if ((component.config as SummaryCardConfig).field === fieldKey) plan.remove.push(component);
        break;
      case "calendar": {
        const cfg = component.config as CalendarConfig;
        if (cfg.dateField === fieldKey || cfg.titleField === fieldKey || cfg.heat?.field === fieldKey) plan.remove.push(component);
        break;
      }
      case "custom":
        // A designed view reads the field in its queries or blocks: it cannot be patched safely, so it goes.
        if (customFieldKeys(component.config as CustomConfig).has(fieldKey)) plan.remove.push(component);
        break;
    }
  }
  return plan;
}

/** A new column shows up in every table of its collection, and in forms that list their fields explicitly. */
export function planFieldAddition(components: ComponentRef[], collectionKey: string, fieldKey: string): FieldRemovalPlan["update"] {
  const updates: FieldRemovalPlan["update"] = [];
  for (const component of components) {
    if ((component.config as { collection?: string }).collection !== collectionKey) continue;
    if (component.type === "table") {
      const cfg = component.config as TableConfig;
      if (cfg.columns.length < TABLE_MAX_COLUMNS && !cfg.columns.includes(fieldKey)) updates.push({ component, config: { ...cfg, columns: [...cfg.columns, fieldKey] } });
    } else if (component.type === "form") {
      const cfg = component.config as FormConfig;
      if (cfg.fields && !cfg.fields.includes(fieldKey)) updates.push({ component, config: { ...cfg, fields: [...cfg.fields, fieldKey] } });
    }
  }
  return updates;
}
