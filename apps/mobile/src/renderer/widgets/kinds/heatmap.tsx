// heatmap: weeks × days in the green ramp by how much each day held (a workout's minutes), Monday on top, month names
// along the top, the trend of the window against the same span before it in the corner. Home fills the card's width
// with small fixed cells; the page spreads its weeks across the width with a less-to-more scale under it. Over the
// month (`period: "month"`) it is that month as a calendar: a column per weekday, its weeks top to bottom, the days
// outside it blank, with no figure and no trend.
import { useState } from "react";

import {
  activeDays,
  heatCellLevels,
  heatMonth,
  heatWeeks,
  heatWeeksDrawn,
  windowTrendTotals,
} from "@storelah/shared/widgets/derive";

import { Heatmap, StatCard, TrendIndicator, trendSpoken } from "../../blocks";
import type { KindProps } from "./types";

export function HeatmapKind({ cfg, data, ctx, look, title, on }: KindProps<"heatmap">) {
  const gap = look.gap ?? (on === "home" ? 2 : 3);
  const [width, setWidth] = useState(0);
  // Home's fixed cells show only the weeks that fit the card: the trend, the shades and their words span those.
  const month = cfg.period === "month";
  const weeks = heatWeeksDrawn(
    look.weeks ?? (on === "home" ? 26 : 12),
    width,
    !month && look.cell ? { cell: look.cell, gap } : undefined,
  );
  const { columns, months } = month ? heatMonth(ctx.today, data.days) : heatWeeks(ctx.today, weeks, data.days);
  // Counts get one shade per count while they are small (heat-scale.ts), sums their quartiles; a day with an entry but
  // nothing summed (a workout without minutes) still shows, in the lowest shade.
  const levels = heatCellLevels(columns, cfg.aggregate === "count");
  const totals = windowTrendTotals(data.days, ctx.today, weeks);
  const active = activeDays(columns.flat().filter((c) => !c.future && !c.outside));
  return (
    <StatCard
      title={title}
      status={
        // With fixed cells the weeks drawn are known once the card is measured: no trend for the wrong span before then.
        cfg.status === "trend" && !month && (!look.cell || width > 0) ? (
          <TrendIndicator
            current={totals.current}
            previous={totals.previous}
            goodDirection={cfg.goodDirection}
            label={(t) => `${trendSpoken(t)} on the ${weeks} weeks before`}
          />
        ) : null
      }
      empty={active === 0}
      bare={look.bare}
      tight={!!look.cell && !month}
      testID={`widget-${ctx.componentId}`}
    >
      <Heatmap
        columns={levels}
        months={months}
        fit={month ? { columns: columns.length, gap } : look.cell ? { cell: look.cell, gap } : { columns: weeks, gap }}
        scale={look.scale}
        accessibilityLabel={`${title}: ${active} active days`}
        onWidth={setWidth}
      />
    </StatCard>
  );
}
