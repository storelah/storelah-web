// heatmap: weeks × days in the green ramp by how much each day held (a workout's minutes), Monday on top, month names
// along the top, the trend of the window against the same span before it in the corner. Home fills the card's width
// with small fixed cells; the page spreads its weeks across the width with a less-to-more scale under it.
import { useState } from "react";

import { activeDays, heatLevels, heatWeeks, heatWeeksDrawn, windowTrendTotals } from "@storelah/shared/widgets/derive";

import { Heatmap, StatCard, TrendIndicator, trendSpoken } from "../../blocks";
import type { KindProps } from "./types";

export function HeatmapKind({ cfg, data, ctx, look, title, on }: KindProps<"heatmap">) {
  const gap = look.gap ?? (on === "home" ? 2 : 3);
  const [width, setWidth] = useState(0);
  // Home's fixed cells show only the weeks that fit the card: the trend, the shades and their words span those.
  const weeks = heatWeeksDrawn(look.weeks ?? (on === "home" ? 26 : 12), width, look.cell ? { cell: look.cell, gap } : undefined);
  const { columns, months } = heatWeeks(ctx.today, weeks, data.days);
  const values = columns.flat().filter((c) => !c.future).map(({ value }) => value);
  // Counts get one shade per count while they are small (heat-scale.ts), sums their quartiles.
  const level = heatLevels(values, 3, cfg.aggregate === "count");
  const levels = columns.map((col) => col.map(({ future, value }) => (future ? -1 : level(value))));
  const totals = windowTrendTotals(data.days, ctx.today, weeks);
  const active = activeDays(values);
  return (
    <StatCard
      title={title}
      status={
        // With fixed cells the weeks drawn are known once the card is measured: no trend for the wrong span before then.
        cfg.status === "trend" && (!look.cell || width > 0) ? (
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
      tight={!!look.cell}
      testID={`widget-${ctx.componentId}`}
    >
      <Heatmap
        columns={levels}
        months={months}
        fit={look.cell ? { cell: look.cell, gap } : { columns: weeks, gap }}
        scale={look.scale}
        accessibilityLabel={`${title}: ${active} active days`}
        onWidth={setWidth}
      />
    </StatCard>
  );
}
