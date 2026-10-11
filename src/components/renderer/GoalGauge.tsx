"use client";

/**
 * A goal's half-dial (GoalComponent, style "gauge"): an ECharts gauge built from the shared chart look
 * (echarts-base.ts). A round-capped progress arc over a soft track, the percentage in the middle, and, with a pace,
 * a short tick on the rim where the figure should be by today. Client only: the option holds a formatter function.
 */
import { EChart } from "./EChart";
import { baseOption, seriesColors } from "./echarts-base";
import type { MeterTone } from "./meters";
import { ON_COLOR_STATUS } from "./color-card";

/** The status colours as literals for the canvas (mirrors --color-ok / -warn / -bad in src/app/tokens.css). */
const STATUS_HEX: Record<Exclude<MeterTone, "data">, string> = { ok: "#16a34a", warn: "#d97706", bad: "#dc2626" };

/** The soft track behind the arc (--color-surface-2), the pace tick (--color-ink-2) and the percentage (--color-ink): on white, and on a colour card. */
const INK = {
  light: { track: "#ededef", tick: "#52525b", text: "#0a0a0a", status: STATUS_HEX },
  onColor: { track: "rgba(255,255,255,0.2)", tick: "rgba(255,255,255,0.9)", text: "#ffffff", status: ON_COLOR_STATUS },
};

const GAUGE = { startAngle: 200, endAngle: -20, min: 0, max: 100, radius: "96%", center: ["50%", "62%"] } as const;

export function GoalGauge({ ratio, tone, pace, colors, onColor }: { ratio: number; tone: MeterTone; pace?: number | null; colors?: string[]; onColor?: boolean }) {
  const ink = onColor ? INK.onColor : INK.light;
  const color = tone === "data" ? seriesColors(colors, onColor)[0] : ink.status[tone];
  const pct = Math.round(ratio * 100);
  const hidden = { axisTick: { show: false }, splitLine: { show: false }, axisLabel: { show: false } };
  const option = {
    ...baseOption([color]),
    series: [
      {
        type: "gauge",
        ...GAUGE,
        progress: { show: true, roundCap: true, width: 14, itemStyle: { color } },
        axisLine: { roundCap: true, lineStyle: { width: 14, color: [[1, ink.track]] } },
        pointer: { show: false },
        anchor: { show: false },
        ...hidden,
        title: { show: false },
        detail: {
          valueAnimation: true,
          offsetCenter: [0, "-8%"],
          fontSize: 28,
          fontWeight: 400,
          color: ink.text,
          formatter: () => `${pct}%`,
        },
        data: [{ value: Math.min(Math.max(pct, 0), 100) }],
      },
      ...(pace != null
        ? [
            {
              // The pace tick: a second, bare gauge whose only drawing is a short pointer at the rim.
              type: "gauge",
              ...GAUGE,
              axisLine: { show: false },
              progress: { show: false },
              ...hidden,
              pointer: { show: true, icon: "rect", length: "16%", width: 3, offsetCenter: [0, "-84%"], itemStyle: { color: ink.tick } },
              anchor: { show: false },
              title: { show: false },
              detail: { show: false },
              tooltip: { show: false },
              data: [{ value: Math.round(Math.min(Math.max(pace, 0), 1) * 100) }],
            },
          ]
        : []),
    ],
  };
  return <EChart option={option} height={150} />;
}
