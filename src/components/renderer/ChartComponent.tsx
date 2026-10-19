"use client";

import type { FieldLike } from "@storelah/shared/domain/dto";
import type { GroupedSeries } from "@/lib/records";
import type { ChartConfig, ChartSeriesOptions } from "@/lib/registry/components";
import { CardTitle } from "@/components/ui";
import { cardFill, ColorCard, GlassWell } from "./color-card";
import { dayLabels, shortValue } from "@/lib/format";
import { bucketLabel } from "@storelah/shared/records/shape";
import { donutCenter } from "@storelah/shared/render/donut";
import { DonutCenter } from "./DonutCenter";
import { EChart } from "./EChart";
import {
  axisTooltip,
  BAR_MAX_WIDTH,
  BAR_RADIUS,
  barTrack,
  baseOption,
  CHART_GRID,
  CHART_HEIGHT,
  categoryAxis,
  chartInk,
  itemTooltip,
  legendBottom,
  lineArea,
  seriesColors,
  valueAxis,
} from "./echarts-base";

/**
 * `colors`: the series colours. Blue by default; a coloured app passes its own; on colour, ON_COLOR_SERIES.
 * `onColor`: drawn on a coloured view's glass well (CustomComponent's onWell): white labels and guides.
 * `config.card: "color"`: the card is filled with the first of `colors` (a colour card) and the chart drawn on colour.
 * `bare`: no card around it, for a chart inside another card (a custom view).
 * `grouped`: with `config.series`, the buckets split into up to six series (groupedSeries): a bar chart stacks them
 * (or sets them side by side with `stack: "grouped"`), a line chart draws one line each; a legend names them.
 * `field`: the plotted number or currency field (none for a count): a pie's centre total and tooltips carry its
 * currency or unit. Entries without a category read "Not set" (bucketLabel), never "(none)".
 */
/** A pie ring's geometry: its centre (a share of the height) and its hole (the inner radius, a share of half the smaller side). */
const PIE = { centerY: 0.44, hole: 0.5 } as const;

export function ChartComponent({
  title,
  config,
  series,
  grouped,
  colors: given,
  bare,
  onColor: onWell,
  field,
}: {
  title: string;
  config: ChartConfig & ChartSeriesOptions;
  series: { label: string; value: number }[];
  grouped?: GroupedSeries;
  colors?: string[];
  bare?: boolean;
  onColor?: boolean;
  field?: Pick<FieldLike, "type" | "options">;
}) {
  const fill = bare ? undefined : cardFill(config.card, given);
  const onColor = onWell || !!fill;
  const colors = seriesColors(given, onColor);
  const ink = chartInk(onColor);
  // Date categories read as days: the full day names each point (tooltip, legend), the axis shows the short one.
  const split = grouped && config.kind !== "pie" ? grouped : undefined;
  const raw = (split ? split.labels : series.map((s) => s.label)).map(bucketLabel);
  const days = dayLabels(raw);
  const labels = days ? days.map((d) => d.full) : raw;
  const shortOf = new Map(days?.map((d) => [d.full, d.short]));
  const empty = split ? split.labels.length === 0 || split.series.length === 0 : series.length === 0;
  const option = split
    ? groupedOption(config, split, labels, { colors, onColor, rotate: labels.length > 6 && !days ? 30 : 0, short: (v) => shortOf.get(v) ?? v })
    : config.kind === "pie"
      ? {
          ...baseOption(colors),
          tooltip: field ? { ...itemTooltip, valueFormatter: (v: unknown) => shortValue(v, field).full } : itemTooltip,
          // A legend under the ring instead of labels around it: outside labels are cut off on a narrow card.
          legend: legendBottom(ink),
          series: [
            {
              type: "pie",
              radius: [`${PIE.hole * 100}%`, "72%"],
              center: ["50%", `${PIE.centerY * 100}%`],
              // Gaps between segments instead of a white border, so the ring works on white and on glass alike.
              padAngle: 2,
              itemStyle: { borderRadius: 6 },
              label: { show: false },
              data: series.map((s, i) => ({ name: labels[i], value: s.value })),
            },
          ],
        }
      : {
          ...baseOption(colors),
          tooltip: axisTooltip,
          grid: CHART_GRID,
          xAxis: categoryAxis(ink, labels, { rotate: series.length > 6 && !days ? 30 : 0, formatter: (v: string) => shortOf.get(v) ?? v }),
          // The scale is shortened (1.2K, 3M); hovering a bar or point shows its exact value (tooltip).
          yAxis: valueAxis(ink),
          series: [
            {
              type: config.kind,
              data: series.map((s) => s.value),
              smooth: true,
              barMaxWidth: BAR_MAX_WIDTH,
              itemStyle: { borderRadius: BAR_RADIUS },
              // bar: a soft full-height track behind each bar, so its height reads against the whole scale.
              ...(config.kind === "bar" ? barTrack(ink) : {}),
              // line: a faint fill under the line, in the series colour.
              ...(config.kind === "line" ? lineArea(onColor) : {}),
            },
          ],
        };
  // A pie's total sits in its hole, compact ("RM 809", "RM 1.2K") and sized to fit; the tooltips keep the exact figures.
  // Only a sum or a count has a total (donutCenter): an average or a minimum per slice leaves the hole empty.
  const center = config.kind === "pie" && !split ? donutCenter(config.y.aggregate, series.map((s) => s.value), field) : null;
  const total = series.reduce((t, s) => t + Math.max(0, s.value), 0);
  const plot = (height: number) =>
    center != null ? (
      <div className="relative">
        <EChart option={option} height={height} />
        <DonutCenter
          value={center}
          full={field && config.y.aggregate !== "count" ? shortValue(total, field).full : String(total)}
          height={height}
          centerY={PIE.centerY}
          holeRatio={PIE.hole}
          color={ink.legend}
          muted={ink.label}
          caption="total"
        />
      </div>
    ) : (
      <EChart option={option} height={height} />
    );
  if (bare) {
    return (
      <div>
        <p className="mb-1 text-xs font-medium text-ink-3">{title}</p>
        {empty ? <p className="py-8 text-center text-sm text-ink-3">No data yet.</p> : plot(CHART_HEIGHT.bare)}
      </div>
    );
  }
  return (
    <ColorCard fill={fill}>
      {/* The title says what is plotted and the legend names the series: no "sum of amount by date (week)" hint. */}
      <CardTitle>{title}</CardTitle>
      {empty ? (
        <p className="py-10 text-center text-sm text-ink-3">No data yet.</p>
      ) : (
        <GlassWell on={onColor}>
          {plot(CHART_HEIGHT.card)}
        </GlassWell>
      )}
    </ColorCard>
  );
}

/**
 * Several series along one axis. Stacked bars share one column (rounded on the top segment only, with the soft track
 * behind the whole column); grouped bars stand side by side; lines are drawn one per series, without the fill, which
 * would muddy where they cross. A legend under the chart names the series, so the grid leaves room for it.
 */
function groupedOption(
  config: ChartConfig & ChartSeriesOptions,
  data: GroupedSeries,
  labels: string[],
  opts: { colors: string[]; onColor?: boolean; rotate: number; short: (v: string) => string },
) {
  const ink = chartInk(opts.onColor);
  const bar = config.kind === "bar";
  const stacked = bar && config.stack !== "grouped";
  // The top segment of each stacked column: the last series with a value there.
  const top = labels.map((_, i) => data.series.reduce((t, s, k) => (s.values[i] !== 0 ? k : t), -1));
  return {
    ...baseOption(opts.colors),
    tooltip: { ...axisTooltip, ...(bar ? { axisPointer: { type: "shadow", shadowStyle: { color: ink.track } } } : {}) },
    grid: { ...CHART_GRID, bottom: CHART_GRID.bottom + 28 },
    legend: legendBottom(ink),
    xAxis: categoryAxis(ink, labels, { rotate: opts.rotate, formatter: opts.short }),
    yAxis: valueAxis(ink),
    series: data.series.map((s, k) => ({
      name: s.label,
      type: config.kind,
      ...(stacked ? { stack: "total" } : {}),
      barMaxWidth: stacked ? BAR_MAX_WIDTH : Math.max(8, Math.round(BAR_MAX_WIDTH / Math.min(data.series.length, 3))),
      ...(bar && (!stacked || k === 0) ? barTrack(ink) : {}),
      ...(bar ? {} : { smooth: true, symbolSize: 6 }),
      data: s.values.map((v, i) => (stacked ? { value: v, itemStyle: { borderRadius: top[i] === k ? BAR_RADIUS : 0 } } : bar ? { value: v, itemStyle: { borderRadius: BAR_RADIUS } } : v)),
    })),
  };
}
