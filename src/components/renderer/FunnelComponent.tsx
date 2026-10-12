"use client";

import type { Field } from "@/lib/db/schema";
import { shortNumber, shortValue } from "@/lib/format";
import type { SeriesPoint } from "@/lib/records";
import type { FunnelConfig } from "@/lib/registry/components";
import { CardTitle, Empty } from "@/components/ui";
import { cardFill, ColorCard, GlassWell } from "./color-card";
import { EChart } from "./EChart";
import { baseOption, CHART_HEIGHT, chartInk, DEFAULT_SERIES, itemTooltip } from "./echarts-base";

/**
 * A #rrggbb colour mixed with white, keeping `keep` (0..1) of it. A solid tint rather than opacity, which the band's
 * label would inherit. Any other colour notation is returned as it is.
 */
function tint(color: string, keep: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return color;
  const mix = (i: number) => Math.round(parseInt(color.slice(i, i + 2), 16) * keep + 255 * (1 - keep)).toString(16).padStart(2, "0");
  return `#${mix(1)}${mix(3)}${mix(5)}`;
}

/** Room per stage: a funnel of many stages grows taller instead of squashing its labels. */
const STAGE_HEIGHT = 44;

/**
 * Stages of a select field in choice order (stages with nothing in them included, as 0), each a band as wide as its
 * value, labelled with the value and its share of the first stage. Not sorted: a stage larger than the one before
 * shows as it is. The funnel takes the left half and the labels a column on the right, so long names fit on a phone.
 * `stages` comes from seriesData with order "choice" (FunnelData fills in the empty stages).
 */
export function FunnelComponent({
  title,
  config,
  stages,
  colors = DEFAULT_SERIES,
  field,
}: {
  title: string;
  config: FunnelConfig;
  stages: SeriesPoint[];
  colors?: string[];
  /** The field a sum adds up, to format its values. */
  field?: Field;
}) {
  // A colour card: filled with the palette's strong tone, the bands drawn in white fading stage by stage.
  const fill = cardFill(config.card, colors);
  const onColor = !!fill;
  const ink = chartInk(onColor);
  const band = (i: number) => {
    const keep = 1 - (0.6 * i) / Math.max(1, stages.length - 1);
    return onColor ? `rgba(255,255,255,${(0.3 + 0.65 * keep).toFixed(2)})` : tint(colors[0], keep);
  };
  const fmt = (v: number) => (config.aggregate === "sum" && field ? shortValue(v, field).short : shortNumber(v).short);
  const first = stages[0]?.value ?? 0;
  const share = (v: number) => (first > 0 ? `${Math.round((v / first) * 100)}%` : "–");
  const max = Math.max(0, ...stages.map((s) => s.value));
  const option = {
    ...baseOption(colors),
    tooltip: { ...itemTooltip, formatter: (p: { name: string; value: number }) => `${p.name}<br/><b>${fmt(p.value)}</b> · ${share(p.value)} of ${stages[0]?.label}` },
    series: [
      {
        type: "funnel",
        sort: "none",
        left: 0,
        top: 4,
        bottom: 4,
        width: "54%",
        min: 0,
        max: max || 1,
        minSize: "8%",
        gap: 3,
        funnelAlign: "center",
        itemStyle: { borderWidth: 0 },
        label: {
          // Outside, to the right of the funnel, joined to its band by a faint line.
          position: "right",
          color: ink.legend,
          fontSize: 12,
          lineHeight: 16,
          formatter: (p: { name: string; value: number; dataIndex: number }) =>
            `{name|${p.name}}\n{value|${fmt(p.value)}}{share|${p.dataIndex === 0 ? "" : `  ${share(p.value)}`}}`,
          rich: {
            name: { color: ink.legend, fontSize: 12 },
            value: { color: onColor ? "#ffffff" : "#0a0a0a", fontSize: 13, fontWeight: 500 },
            share: { color: ink.label, fontSize: 12 },
          },
        },
        labelLine: { show: true, length: 12, lineStyle: { color: ink.guide } },
        emphasis: { label: { fontSize: 12 } },
        // One data colour, fading stage by stage: the funnel reads as one flow, not as unrelated categories.
        data: stages.map((s, i) => ({ name: s.label, value: s.value, itemStyle: { color: band(i) } })),
      },
    ],
  };
  const conversion = stages.length > 1 && first > 0 ? `${share(stages[stages.length - 1].value)} reach ${stages[stages.length - 1].label}` : undefined;
  return (
    <ColorCard fill={fill}>
      <CardTitle hint={conversion}>{title}</CardTitle>
      {max === 0 ? (
        <Empty>Nothing in any stage yet.</Empty>
      ) : (
        <GlassWell on={onColor}>
          <EChart option={option} height={Math.max(CHART_HEIGHT.card, stages.length * STAGE_HEIGHT)} />
        </GlassWell>
      )}
    </ColorCard>
  );
}
