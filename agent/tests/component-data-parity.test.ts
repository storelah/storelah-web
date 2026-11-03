/**
 * The shared wire types for a component's data (packages/shared/src/records/component-data.ts, read by the Expo app)
 * against what each web renderer view's `load` returns (src/components/renderer/views/*). The check is at compile time
 * (`pnpm typecheck` covers this file): a view whose data shape drifts from ComponentDataByType fails the build.
 * `form` has no `load` (it draws without data), so it is left out.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ComponentView } from "@/components/renderer/views/view";
import type { burndownView } from "@/components/renderer/views/burndown";
import type { calendarView } from "@/components/renderer/views/calendar";
import type { chartView } from "@/components/renderer/views/chart";
import type { customView } from "@/components/renderer/views/custom";
import type { filterChipsView } from "@/components/renderer/views/filter_chips";
import type { funnelView } from "@/components/renderer/views/funnel";
import type { goalView } from "@/components/renderer/views/goal";
import type { heatmapView } from "@/components/renderer/views/heatmap";
import type { kanbanView } from "@/components/renderer/views/kanban";
import type { leaderboardView } from "@/components/renderer/views/leaderboard";
import type { streakView } from "@/components/renderer/views/streak";
import type { summaryCardView } from "@/components/renderer/views/summary_card";
import type { tableView } from "@/components/renderer/views/table";
import type { upcomingView } from "@/components/renderer/views/upcoming";
import type { widgetView } from "@/components/renderer/views/widget";
import type { blocksView } from "@/components/renderer/views/blocks";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DataOf<V> = V extends ComponentView<any, infer D> ? D : never;
/** Exact equality: optional vs required fields and extra keys both count as a difference. */
type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

type Views = {
  table: typeof tableView;
  chart: typeof chartView;
  summary_card: typeof summaryCardView;
  calendar: typeof calendarView;
  funnel: typeof funnelView;
  heatmap: typeof heatmapView;
  burndown: typeof burndownView;
  goal: typeof goalView;
  streak: typeof streakView;
  leaderboard: typeof leaderboardView;
  upcoming: typeof upcomingView;
  kanban: typeof kanbanView;
  filter_chips: typeof filterChipsView;
  custom: typeof customView;
  widget: typeof widgetView;
  blocks: typeof blocksView;
};

// Every type with data has a view here, and each view's data is exactly the shared type.
const covered: { [K in Exclude<keyof ComponentDataByType, "form">]: Same<DataOf<Views[K]>, ComponentDataByType[K]> } = {
  table: true,
  chart: true,
  summary_card: true,
  calendar: true,
  funnel: true,
  heatmap: true,
  burndown: true,
  goal: true,
  streak: true,
  leaderboard: true,
  upcoming: true,
  kanban: true,
  filter_chips: true,
  custom: true,
  widget: true,
  blocks: true,
};

test("every component type with data is checked against the shared wire type", () => {
  assert.ok(Object.values(covered).every((v) => v === true));
  assert.equal(Object.keys(covered).length, 15);
});
