// Every component type's native view, keyed by type (web: src/components/renderer/views/index.ts). The mapped type
// makes it exhaustive: a type added to the registry (MODULES) without a view here is a type error, and each view's
// data is typed by what the server sends for that type (ComponentDataByType).
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ComponentType, ConfigOf } from "@storelah/shared/registry/components";

import { formView } from "./form";
import { tableView } from "./table";
import { chartView } from "./chart";
import { summaryCardView } from "./summary_card";
import { calendarView } from "./calendar";
import { funnelView } from "./funnel";
import { heatmapView } from "./heatmap";
import { burndownView } from "./burndown";
import { goalView } from "./goal";
import { streakView } from "./streak";
import { leaderboardView } from "./leaderboard";
import { upcomingView } from "./upcoming";
import { kanbanView } from "./kanban";
import { filterChipsView } from "./filter_chips";
import { customView } from "./custom";
import { widgetView } from "./widget";
import { blocksView } from "./blocks";
import type { MobileView } from "./view";

export type { Collection, Field, MobileView, RenderCtx, ViewProps } from "./view";

export const VIEWS: { [K in ComponentType]: MobileView<ConfigOf<K>, ComponentDataByType[K]> } = {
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

// Erased once here for the dispatcher (Renderer), which hands a view only a config the server validated against its
// type's latest schema and the data the server computed for that same type.
const ERASED = new Map(Object.entries(VIEWS) as [string, MobileView<unknown, unknown>][]);

/** The view of a type, or undefined for a type this build does not know. */
export function viewFor(type: string): MobileView<unknown, unknown> | undefined {
  return ERASED.get(type);
}
