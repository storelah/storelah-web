// week_bars: this week Monday to Sunday as bars (tasks done each day): past days grey, today ink, days to come stubs.
// The figure is the week's total with the trend against last week in the corner. `layout: "inline"` (Home) draws
// small bars beside the figure; stacked (the page), taller bars under it with a value over each.
import { weekDays, weekTotal } from "@storelah/shared/widgets/derive";

import { BarChart, StatCard, TrendIndicator, trendSpoken } from "../../blocks";
import { fmtFor } from "../format";
import { byOf, type KindProps } from "./types";

export function WeekBarsKind({ cfg, data, ctx, look, title }: KindProps<"week_bars">) {
  const fmt = fmtFor(byOf(cfg) === "count" ? undefined : ctx.field(cfg.field));
  const days = weekDays(ctx.today, data.days, byOf(cfg));
  const total = weekTotal(days);
  const inline = look.layout === "inline";
  const chart = (
    <BarChart
      values={days.map(({ value }) => value)}
      labels={days.map((d) => d.label)}
      todayIndex={days.findIndex((d) => d.when === "today")}
      highlight="timeline"
      valueLabels={look.valueLabels}
      format={fmt.bare}
      height={look.height ?? (inline ? 40 : 140)}
      layout={inline ? "inline" : "fill"}
      accessibilityLabel={`${title}: ${days.map(({ day, value }) => `${day} ${fmt.full(value)}`).join(", ")}`}
    />
  );
  return (
    <StatCard
      title={title}
      status={
        cfg.status === "trend" ? (
          <TrendIndicator
            current={total}
            previous={data.previous}
            goodDirection={cfg.goodDirection}
            label={(t) => `${trendSpoken(t)} on last week`}
          />
        ) : null
      }
      value={fmt.whole(total)}
      valueFull={fmt.full(total)}
      unit={look.unit}
      aside={inline ? chart : undefined}
      empty={total === 0 && !inline}
      bare={look.bare}
      testID={`widget-${ctx.componentId}`}
    >
      {inline ? null : chart}
    </StatCard>
  );
}
