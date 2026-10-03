"use client";

import dynamic from "next/dynamic";
import type { ChartConfig } from "@/lib/registry/components";
import { Card, CardTitle } from "@/components/ui";
import { DEFAULT_DATA_THEME } from "@/lib/themes";
import { shortNumber } from "@/lib/format";

/** A tooltip's value: the exact figure. */
const full = (v: unknown) => (typeof v === "number" ? shortNumber(v).full : String(v ?? ""));

const ReactECharts = dynamic(() => import("echarts-for-react"), { ssr: false });

const DEFAULT_SERIES = [...DEFAULT_DATA_THEME.chart];

/** Series on a coloured view: white at falling strengths, so they read on any fill without a colour of their own. */
export const ON_COLOR_SERIES = ["rgba(255,255,255,0.95)", "rgba(255,255,255,0.72)", "rgba(255,255,255,0.52)", "rgba(255,255,255,0.36)", "rgba(255,255,255,0.24)", "rgba(255,255,255,0.14)"];

/**
 * The two colour schemes of a chart (design-system.md, "Charts"). Guides are faint dashed horizontals with a soft
 * column track behind each bar: enough to trace a value across, never a ruled grid.
 */
const SCHEME = {
  light: { label: "#8b8b94", legend: "#52525b", guide: "rgba(10,10,10,0.08)", track: "rgba(10,10,10,0.035)" },
  onColor: { label: "rgba(255,255,255,0.72)", legend: "rgba(255,255,255,0.86)", guide: "rgba(255,255,255,0.18)", track: "rgba(255,255,255,0.08)" },
};

/**
 * `colors`: the series colours. Blue by default; a coloured app passes its own; on colour, ON_COLOR_SERIES.
 * `onColor`: drawn on a coloured view's glass well (CustomComponent's onWell): white labels and guides.
 * `bare`: no card around it, for a chart inside another card (a custom view).
 */
export function ChartComponent({
  title,
  config,
  series,
  colors = DEFAULT_SERIES,
  bare,
  onColor,
}: {
  title: string;
  config: ChartConfig;
  series: { label: string; value: number }[];
  colors?: string[];
  bare?: boolean;
  onColor?: boolean;
}) {
  const ink = onColor ? SCHEME.onColor : SCHEME.light;
  const option =
    config.kind === "pie"
      ? {
          color: colors,
          animationDuration: 300,
          tooltip: { trigger: "item", valueFormatter: full },
          // A legend under the ring instead of labels around it: outside labels are cut off on a narrow card.
          legend: { bottom: 0, icon: "circle", itemWidth: 8, itemHeight: 8, itemGap: 12, textStyle: { color: ink.legend, fontSize: 12 } },
          series: [
            {
              type: "pie",
              radius: ["50%", "72%"],
              center: ["50%", "44%"],
              // Gaps between segments instead of a white border, so the ring works on white and on glass alike.
              padAngle: 2,
              itemStyle: { borderRadius: 6 },
              label: { show: false },
              data: series.map((s) => ({ name: s.label, value: s.value })),
            },
          ],
        }
      : {
          color: colors,
          animationDuration: 300,
          tooltip: { trigger: "axis", valueFormatter: full },
          grid: { left: 40, right: 12, top: 12, bottom: 36 },
          xAxis: {
            type: "category",
            data: series.map((s) => s.label),
            axisLine: { show: false },
            axisTick: { show: false },
            // Every category labelled (ECharts otherwise skips some when narrow); long ones are cut short instead.
            axisLabel: { color: ink.label, interval: 0, rotate: series.length > 6 ? 30 : 0, width: 72, overflow: "truncate" },
          },
          yAxis: {
            type: "value",
            splitNumber: 4,
            splitLine: { show: true, lineStyle: { color: ink.guide, type: [4, 4], width: 1 } },
            axisLine: { show: false },
            axisTick: { show: false },
            // The scale is shortened (1.2K, 3M); hovering a bar or point shows its exact value (tooltip).
            axisLabel: { color: ink.label, formatter: (v: number) => shortNumber(v).short },
          },
          series: [
            {
              type: config.kind,
              data: series.map((s) => s.value),
              smooth: true,
              barMaxWidth: 28,
              itemStyle: { borderRadius: [8, 8, 0, 0] },
              // bar: a soft full-height track behind each bar, so its height reads against the whole scale.
              ...(config.kind === "bar" ? { showBackground: true, backgroundStyle: { color: ink.track, borderRadius: [8, 8, 0, 0] } } : {}),
              // line: a faint fill under the line, in the series colour.
              ...(config.kind === "line" ? { areaStyle: { opacity: onColor ? 0.12 : 0.08 }, symbolSize: 6 } : {}),
            },
          ],
        };
  if (bare) {
    return (
      <div>
        <p className="mb-1 text-xs font-medium text-ink-3">{title}</p>
        {series.length === 0 ? <p className="py-8 text-center text-sm text-ink-3">No data yet.</p> : <ReactECharts option={option} style={{ height: 220 }} notMerge lazyUpdate />}
      </div>
    );
  }
  return (
    <Card>
      <CardTitle
        hint={`${config.y.aggregate}${config.y.field ? ` of ${config.y.field}` : ""} by ${config.x.field}${config.x.bucket !== "value" ? ` (${config.x.bucket})` : ""}`}
      >
        {title}
      </CardTitle>
      {series.length === 0 ? (
        <p className="py-10 text-center text-sm text-ink-3">No data yet.</p>
      ) : (
        <ReactECharts option={option} style={{ height: 240 }} notMerge lazyUpdate />
      )}
    </Card>
  );
}
