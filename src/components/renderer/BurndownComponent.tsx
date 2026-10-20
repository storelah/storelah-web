"use client";

import type { Field } from "@/lib/db/schema";
import { dayLabels, shortNumber, shortValue } from "@/lib/format";
import { burndownHint, burndownSeries, burndownVerdict, paceDash } from "@storelah/shared/render/burndown";
import type { DayBucket, DayRange } from "@/lib/records";
import type { BurndownConfig } from "@/lib/registry/components";
import { CardTitle, Chip, cx } from "@/components/ui";
import { cardFill, ColorCard, GlassWell, ON_COLOR_STATUS } from "./color-card";
import { EChart } from "./EChart";
import { REFERENCE_LINE } from "@storelah/shared/theme/chart";
import { axisTooltip, baseOption, CHART_GRID, CHART_HEIGHT, categoryAxis, chartInk, DEFAULT_SERIES, lineArea, seriesColors, valueAxis } from "./echarts-base";

export { burndownPace } from "@storelah/shared/render/burndown";

/**
 * A budget being used up: the running total of a number or currency field day by day (solid, up to today) beside a
 * even-pace line (dashed unless config.paceStyle is "solid") from 0 on the first day to the budget on the last. Above the chart, what is left of the budget
 * and a verdict chip: on track, on pace to overspend (warn: the current daily rate runs past the budget by the end),
 * or over (bad). `days` comes from dayBuckets (sum) over `range`, only days with entries.
 */
export function BurndownComponent({
  title,
  config,
  range,
  today,
  days,
  colors = DEFAULT_SERIES,
  field,
}: {
  title: string;
  config: BurndownConfig;
  /** The period drawn, half-open (records.ts DayRange). */
  range: DayRange;
  today: string;
  days: DayBucket[];
  colors?: string[];
  /** The summed field, to format money and units. */
  field?: Field;
}) {
  // A colour card: filled with the palette's strong tone, the lines drawn in white and light status tints.
  const fill = cardFill(config.card, colors);
  const onColor = !!fill;
  const ink = chartInk(onColor);
  const fmt = (v: number) => (field ? shortValue(Math.round(v * 100) / 100, field) : shortNumber(Math.round(v * 100) / 100));
  const { pace, spent, dates, actual, ideal } = burndownSeries(config.budget, range, today, days);
  const named = dayLabels(dates)!;
  const shortOf = new Map(named.map((d) => [d.full, d.short]));
  const status = onColor ? ON_COLOR_STATUS : { warn: "#d97706", bad: "#dc2626" }; // --color-warn / --color-bad
  const lineColor = pace.tone === "ok" ? seriesColors(colors, onColor)[0] : status[pace.tone];
  const axis = categoryAxis(
    ink,
    named.map((d) => d.full),
    { formatter: (v: string) => shortOf.get(v) ?? v },
  );
  const option = {
    ...baseOption(colors),
    tooltip: axisTooltip,
    grid: CHART_GRID,
    // A label every few days: a month of days cannot all be named on a phone.
    xAxis: { ...axis, boundaryGap: false, axisLabel: { ...axis.axisLabel, interval: Math.max(0, Math.ceil(pace.total / 5) - 1) } },
    yAxis: { ...valueAxis(ink), max: (v: { max: number }) => Math.max(v.max, config.budget) },
    series: [
      { name: "Spent", type: "line", data: actual, showSymbol: false, ...lineArea(onColor), itemStyle: { color: lineColor }, lineStyle: { color: lineColor, width: 2.5 } },
      // A target, not data: a light neutral, thin and dashed, behind the running total.
      { name: "Even pace", type: "line", data: ideal, showSymbol: false, z: 1, itemStyle: { color: ink.reference }, lineStyle: { color: ink.reference, type: paceDash(config.paceStyle) ?? "solid", width: REFERENCE_LINE.width } },
    ],
  };
  const verdict = burndownVerdict(pace, config.budget, (v) => fmt(v).short);
  return (
    <ColorCard fill={fill}>
      <CardTitle hint={burndownHint(fmt(config.budget).short, title)}>{title}</CardTitle>
      <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className={cx("text-3xl font-normal tracking-tight", pace.tone === "bad" ? "text-bad" : "text-ink")} title={fmt(pace.left).full}>
            {fmt(Math.abs(pace.left)).short}
          </p>
          <p className="mt-1 text-xs text-ink-3">
            {pace.left < 0 ? "over budget" : "left"} · {fmt(spent).short} spent
          </p>
        </div>
        <Chip tone={pace.tone}>{verdict}</Chip>
      </div>
      <GlassWell on={onColor}>
        <EChart option={option} height={CHART_HEIGHT.card} />
      </GlassWell>
    </ColorCard>
  );
}
