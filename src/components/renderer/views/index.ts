/**
 * Every component type's view, keyed by type. The mapped type makes it exhaustive: a type added to the registry
 * (src/lib/registry/components.ts MODULES) without a view here is a type error.
 */
import type { ComponentType, ConfigOf } from "@/lib/registry/components";
import { burndownView } from "./burndown";
import { calendarView } from "./calendar";
import { chartView } from "./chart";
import { customView } from "./custom";
import { filterChipsView } from "./filter_chips";
import { formView } from "./form";
import { funnelView } from "./funnel";
import { goalView } from "./goal";
import { heatmapView } from "./heatmap";
import { kanbanView } from "./kanban";
import { leaderboardView } from "./leaderboard";
import { streakView } from "./streak";
import { summaryCardView } from "./summary_card";
import { tableView } from "./table";
import { upcomingView } from "./upcoming";
import { widgetView } from "./widget";
import { blocksView } from "./blocks";
import type { ComponentView } from "./view";

export type { ComponentView, LoadCtx, RelatedCol, RenderCtx, ViewMode } from "./view";

const VIEWS: { [K in ComponentType]: ComponentView<ConfigOf<K>> } = {
  form: formView,
  table: tableView,
  chart: chartView,
  summary_card: summaryCardView,
  calendar: calendarView,
  funnel: funnelView,
  heatmap: heatmapView,
  burndown: burndownView,
  goal: goalView,
  streak: streakView,
  leaderboard: leaderboardView,
  upcoming: upcomingView,
  kanban: kanbanView,
  filter_chips: filterChipsView,
  custom: customView,
  widget: widgetView,
  blocks: blocksView,
};

const ERASED = new Map<string, ComponentView<unknown>>(Object.entries(VIEWS));

/**
 * The view of a type, erased to plain configs for the dispatchers (Renderer, TemplatePreview), which only hand it a
 * config already validated against that type's latest schema.
 */
export function viewFor(type: string): ComponentView<unknown> | undefined {
  return ERASED.get(type);
}
