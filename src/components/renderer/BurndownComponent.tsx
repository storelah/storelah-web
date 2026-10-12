"use client";

import type { Field } from "@/lib/db/schema";
import { addLocalDays, dayLabels, shortNumber, shortValue } from "@/lib/format";
import type { DayBucket, DayRange } from "@/lib/records";
import type { BurndownConfig } from "@/lib/registry/components";
import { CardTitle, Chip, cx } from "@/components/ui";
import { cardFill, ColorCard, GlassWell, ON_COLOR_STATUS } from "./color-card";
import { EChart } from "./EChart";
import { axisTooltip, baseOption, CHART_GRID, CHART_HEIGHT, categoryAxis, chartInk, DEFAULT_SERIES, lineArea, seriesColors, valueAxis } from "./echarts-base";

/** Days from `from` up to (not including) `to`. */
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Where the period stands: spent so far, what is left, and where today's pace ends up. */
export function burndownPace(budget: number, range: DayRange, today: string, spent: number) {
  const total = Math.max(1, daysBetween(range.from, range.to));
  // Days gone, today included; 0 before the period starts, all of them once it has ended.
  const elapsed = Math.max(0, Math.min(total, daysBetween(range.from, today) + 1));
  const projected = elapsed === 0 ? spent : (spent / elapsed) * total;
  const tone: "ok" | "warn" | "bad" = spent > budget ? "bad" : projected > budget ? "warn" : "ok";
  return { total, elapsed, left: budget - spent, projected, tone };
}

/**
 * A budget being used up: the running total of a number or currency field day by day (solid, up to today) beside a
 * dashed even-pace line from 0 on the first day to the budget on the last. Above the chart, what is left of the budget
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
  const byDay = new Map(days.map((d) => [d.day, d.value]));
  const pace = burndownPace(config.budget, range, today, days.filter((d) => d.day <= today && d.day >= range.from).reduce((s, d) => s + d.value, 0));
  const spent = config.budget - pace.left;

  const dates = Array.from({ length: pace.total }, (_, i) => addLocalDays(range.from, i));
  const named = dayLabels(dates)!;
  const shortOf = new Map(named.map((d) => [d.full, d.short]));
  // The running total stops at today: the days after it have not happened.
  let running = 0;
  const actual = dates.map((d) => {
    if (d > today) return null;
    running += byDay.get(d) ?? 0;
    return Math.round(running * 100) / 100;
  });
  const ideal = dates.map((_, i) => Math.round(((config.budget * (i + 1)) / pace.total) * 100) / 100);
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
      { name: "Even pace", type: "line", data: ideal, showSymbol: false, itemStyle: { color: ink.label }, lineStyle: { color: ink.label, type: [5, 5], width: 1.5 } },
    ],
  };
  const verdict =
    pace.tone === "bad"
      ? `Over by ${fmt(-pace.left).short}`
      : pace.tone === "warn"
        ? `On pace to overspend by ${fmt(pace.projected - config.budget).short}`
        : pace.elapsed === 0
          ? "Not started"
          : "On track";
  return (
    <ColorCard fill={fill}>
      <CardTitle hint={`${fmt(config.budget).short} budget`}>{title}</CardTitle>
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
