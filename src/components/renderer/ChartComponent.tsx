"use client";

import dynamic from "next/dynamic";
import type { ChartConfig } from "@/lib/registry/components";
import { Card, CardTitle } from "@/components/ui";

const ReactECharts = dynamic(() => import("echarts-for-react"), { ssr: false });

const GREYS = ["#0a0a0a", "#52525b", "#8b8b94", "#b4b4bb", "#d4d4d8", "#e5e5e8"];

/**
 * `colors`: the series colours. Greys by default; a coloured app passes its own. Axes and labels never change.
 * `bare`: no card around it, for a chart inside another card (a custom view).
 */
export function ChartComponent({
  title,
  config,
  series,
  colors = GREYS,
  bare,
}: {
  title: string;
  config: ChartConfig;
  series: { label: string; value: number }[];
  colors?: string[];
  bare?: boolean;
}) {
  const option =
    config.kind === "pie"
      ? {
          color: colors,
          animationDuration: 300,
          tooltip: { trigger: "item" },
          series: [
            {
              type: "pie",
              radius: ["55%", "78%"],
              itemStyle: { borderRadius: 8, borderColor: "#fff", borderWidth: 2 },
              label: { color: "#52525b" },
              data: series.map((s) => ({ name: s.label, value: s.value })),
            },
          ],
        }
      : {
          color: colors,
          animationDuration: 300,
          tooltip: { trigger: "axis" },
          grid: { left: 40, right: 12, top: 12, bottom: 36 },
          xAxis: {
            type: "category",
            data: series.map((s) => s.label),
            axisLine: { lineStyle: { color: "#e5e5e8" } },
            axisLabel: { color: "#8b8b94", rotate: series.length > 6 ? 30 : 0 },
          },
          yAxis: { type: "value", splitLine: { lineStyle: { color: "#f0f0f2" } }, axisLabel: { color: "#8b8b94" } },
          series: [{ type: config.kind, data: series.map((s) => s.value), smooth: true, barMaxWidth: 28, itemStyle: { borderRadius: [8, 8, 0, 0] } }],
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
