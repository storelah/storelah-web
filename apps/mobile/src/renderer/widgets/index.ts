// Every widget kind's view, keyed by kind: the mapped type makes it exhaustive, so a kind added to WIDGET_KINDS
// without a view here is a type error. Each kind composes only the generic blocks (renderer/blocks); what it computes
// comes from @storelah/shared/widgets/derive, how it looks on each surface from surfaceOf.
import type { WidgetKind } from "@storelah/shared/registry/types/widget";

import { CostPerUseKind } from "./kinds/cost_per_use";
import { DailyBarsKind } from "./kinds/daily_bars";
import { EntriesKind } from "./kinds/entries";
import { GroupShareKind } from "./kinds/group_share";
import { HeatmapKind } from "./kinds/heatmap";
import { ItemBoardKind } from "./kinds/item_board";
import { OpenItemsKind } from "./kinds/open_items";
import { ProgressKind } from "./kinds/progress";
import { TopValuesKind } from "./kinds/top_values";
import { TotalKind } from "./kinds/total";
import type { KindView } from "./kinds/types";
import { WeekBarsKind } from "./kinds/week_bars";
import { WeekDaysKind } from "./kinds/week_days";

export const KINDS: { [K in WidgetKind]: KindView<K> } = {
  total: TotalKind,
  daily_bars: DailyBarsKind,
  group_share: GroupShareKind,
  entries: EntriesKind,
  open_items: OpenItemsKind,
  item_board: ItemBoardKind,
  week_bars: WeekBarsKind,
  week_days: WeekDaysKind,
  heatmap: HeatmapKind,
  top_values: TopValuesKind,
  progress: ProgressKind,
  cost_per_use: CostPerUseKind,
};

export type { KindProps } from "./kinds/types";
