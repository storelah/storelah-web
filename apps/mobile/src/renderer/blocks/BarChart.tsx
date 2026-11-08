// A small bar chart of a few days. Two highlights: `over_limit` (bars at or under a limit in ink, over it in red, a
// dotted line at the limit and a hairline baseline) and `timeline` (days before today grey, today ink, days to come a
// flat stub, bars spread edge to edge). A 0 is always a flat grey stub; every value 0 (or none) is "Nothing yet".
// Values sit over every bar, over today's only, or none; day labels sit under, today's in ink.
import { useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Svg, { Line, Rect, Text as SvgText } from "react-native-svg";

import type { ValueLabels } from "@storelah/shared/registry/types/widget";
import { barTones, type BarTone } from "@storelah/shared/widgets/derive";

import { FONTS, TYPE, useInk, WIDGET, type Ink } from "@/ui/tokens";

import { EmptyLine } from "./EmptyLine";

export type BarChartProps = {
  values: number[];
  labels: string[];
  /** Today's bar; the last one when left out. */
  todayIndex?: number;
  limit?: number | null;
  highlight?: "over_limit" | "timeline" | "none";
  valueLabels?: ValueLabels;
  format?: (v: number) => string;
  /** The plot's height, bars only (the value and label bands are added to it). */
  height: number;
  barWidth?: number;
  /** `fill` takes the card's width; `inline` is a fixed narrow chart beside the figure. */
  layout?: "fill" | "inline";
  accessibilityLabel: string;
  emptyText?: string;
  testID?: string;
};

const B = WIDGET.bar;

export function barFill(tone: BarTone, ink: Ink): string {
  switch (tone) {
    case "bad":
      return ink.bad;
    case "muted":
      return ink.ink3;
    case "stub":
      return ink.line;
    default:
      return ink.ink;
  }
}

export function BarChart({
  values,
  labels,
  todayIndex = values.length - 1,
  limit = null,
  highlight = "none",
  valueLabels = "none",
  format = String,
  height,
  barWidth,
  layout = "fill",
  accessibilityLabel,
  emptyText,
  testID,
}: BarChartProps) {
  const ink = useInk();
  const [measured, setMeasured] = useState(0);
  const width = layout === "inline" ? B.inlineWidth : measured;
  const n = values.length;

  if (n === 0 || values.every((v) => !(v > 0))) return <EmptyLine text={emptyText} testID="bar-chart-empty" />;

  const timeline = highlight === "timeline";
  const tones = barTones(
    values,
    timeline
      ? { kind: "timeline", todayIndex }
      : { kind: "over_limit", limit: highlight === "over_limit" && limit != null ? limit : Infinity },
  );
  const bw =
    barWidth ??
    (timeline
      ? layout === "inline"
        ? B.width.inline
        : B.width.timeline
      : valueLabels === "all"
        ? B.width.all
        : B.width.some);
  const radius = bw >= B.width.some ? B.radius : B.radiusSmall;
  const stub = timeline ? B.stubTimeline : B.stub;
  const top = valueLabels === "none" ? 0 : B.valueBand;
  const bottom = labels.length > 0 ? (timeline ? B.labelBandTimeline : B.labelBand) : 0;
  const labelBase = timeline ? B.labelBaseTimeline : B.labelBase;
  const showLimit = highlight === "over_limit" && limit != null && limit > 0;
  const max = Math.max(...values, showLimit ? (limit as number) : 0);
  const y = (v: number) => top + height - (v / max) * height;
  // Timeline bars run edge to edge; the others sit centred in equal slots.
  const gap = n > 1 ? (width - n * bw) / (n - 1) : 0;
  const slot = width / n;
  const centre = (i: number) => (timeline ? i * (bw + gap) + bw / 2 : slot * i + slot / 2);

  const onLayout = (e: LayoutChangeEvent) => setMeasured(e.nativeEvent.layout.width);
  const total = top + height + bottom;

  return (
    <View
      style={layout === "inline" ? { width: B.inlineWidth } : styles.fill}
      onLayout={layout === "inline" ? undefined : onLayout}
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      testID={testID ?? "bar-chart"}
    >
      {width > 0 ? (
        <Svg width={width} height={total}>
          {showLimit ? (
            <Line
              testID="bar-chart-limit"
              x1={0}
              x2={width}
              y1={y(limit as number)}
              y2={y(limit as number)}
              stroke={ink.ink3}
              strokeWidth={B.limitStroke}
              strokeDasharray={B.limitDash}
              strokeLinecap="round"
            />
          ) : null}
          {highlight === "over_limit" ? (
            <Line x1={0} x2={width} y1={top + height + 0.5} y2={top + height + 0.5} stroke={ink.line} strokeWidth={1} />
          ) : null}
          {values.map((v, i) => {
            const tone = tones[i] ?? "ink";
            const cx = centre(i);
            const isStub = tone === "stub" || !(v > 0);
            const h = isStub ? stub : Math.max((v / max) * height, timeline ? B.stubTimeline : B.stub);
            const future = timeline && i > todayIndex;
            const labelled = !future && (valueLabels === "all" || (valueLabels === "today" && i === todayIndex));
            return [
              <Rect
                key={`b${i}`}
                testID={`bar-${i}`}
                x={cx - bw / 2}
                y={top + height - h}
                width={bw}
                height={h}
                rx={isStub ? stub / 2 : radius}
                fill={isStub ? ink.line : barFill(tone, ink)}
              />,
              labelled ? (
                <SvgText
                  key={`v${i}`}
                  testID={`bar-value-${i}`}
                  x={cx}
                  y={top + height - h - B.valueGap}
                  textAnchor="middle"
                  fontFamily={FONTS.medium}
                  fontSize={TYPE.sm}
                  fill={tone === "bad" ? ink.bad : ink.ink}
                >
                  {format(v)}
                </SvgText>
              ) : null,
              labels[i] != null && bottom > 0 ? (
                <SvgText
                  key={`l${i}`}
                  testID={`bar-label-${i}`}
                  x={cx}
                  y={top + height + labelBase}
                  textAnchor="middle"
                  fontFamily={i === todayIndex ? FONTS.medium : FONTS.regular}
                  fontSize={TYPE.sm}
                  fill={i === todayIndex ? ink.ink : ink.ink3}
                >
                  {labels[i]}
                </SvgText>
              ) : null,
            ];
          })}
        </Svg>
      ) : (
        <View style={{ height: total }} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { alignSelf: "stretch" } });
