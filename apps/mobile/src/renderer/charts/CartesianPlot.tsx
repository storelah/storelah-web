// The plot every x/y chart shares (web echarts-base.ts: grid, axes, tooltip), drawn with victory-native on Skia: four
// dashed value guides with shortened labels, at most six x labels, no frame. Holding a finger on the plot scrubs it:
// a guide follows the finger, dots sit on the lines, the bucket's exact figures read out across the top (all on the UI
// thread), and a selection tick marks each new bucket. Series are drawn by the caller from the points it hands back.
import { useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useAnimatedReaction, useDerivedValue, useReducedMotion, useSharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Circle, DashPathEffect, Line, Text as SkText, useFont, vec } from "@shopify/react-native-skia";
import { CartesianChart, useChartPressState, type ChartBounds, type PointsArray } from "victory-native";

import type { ChartInk } from "@storelah/shared/theme/chart";

import { haptic } from "@/ui/haptics";
import { EASE_IN_OUT } from "@/ui/motion";
import { useInk } from "@/ui/tokens";

import { CHART_HEIGHT, tickIndices, type PlotRow, type YKey } from "./model";

const GEIST = require("../../../assets/fonts/Geist-Regular.ttf");

/** The axis and readout face: Geist at the web's 11 px axis size. Null while it loads (axes then draw no labels). */
export function useChartFont(size = 11) {
  return useFont(GEIST, size);
}

/** A data change re-shapes the series over 300 ms; under Reduce Motion they jump. */
export type PlotAnimation = { type: "timing"; duration: number; easing: typeof EASE_IN_OUT } | undefined;

export type PlotDraw = {
  points: Record<YKey, PointsArray>;
  chartBounds: ChartBounds;
  /** Where 0 sits: a line's fill stands on this, not on the bounds' bottom (lines sit LINE_INSET above it). */
  baseline: number;
  animate: PlotAnimation;
};

/**
 * Room under the value 0 on a line plot: victory clips the series to the chart bounds, so a line running along 0 on
 * the bottom edge lost the lower half of its stroke and read thinner than the rest. Half the widest line (2.5) plus
 * its round cap, so a flat stretch at 0 shows the full stroke.
 */
export const LINE_INSET = 2;

/** Room above the plot for the press readout. */
const READOUT = 18;

const CHART_MORPH: PlotAnimation = { type: "timing", duration: 300, easing: EASE_IN_OUT };

export function CartesianPlot({
  rows,
  yKeys,
  short,
  readouts,
  ink,
  axisLabel,
  yDomain,
  bars,
  dots = [],
  height = CHART_HEIGHT,
  children,
}: {
  rows: PlotRow[];
  yKeys: YKey[];
  /** The x label of each bucket (only every few are drawn when there are many). */
  short: string[];
  /** What a press on each bucket reads out. */
  readouts: string[];
  ink: ChartInk;
  /** A value-axis label, shortened (1.2K). */
  axisLabel: (n: number) => string;
  /** The value axis: from 0 to the data's top by default, or this span. */
  yDomain?: [number, number];
  /** Bars stand on buckets: half a bar of room at each end. */
  bars?: boolean;
  /** Series that get a dot under the finger (lines). */
  dots?: { key: YKey; color: string }[];
  height?: number;
  children: (draw: PlotDraw) => ReactNode;
}) {
  const font = useChartFont();
  // The readout in the card's ink: near-black on white, white on a colour card.
  const readoutColor = useInk().ink;
  const reduced = useReducedMotion();
  // New data morphs the drawn paths in place (on-screen movement: EASE_IN_OUT); under Reduce Motion they redraw.
  const animate: PlotAnimation = reduced ? undefined : CHART_MORPH;
  // The press state is made once per set of series: the caller keys this plot by its y keys.
  const [init] = useState(() => ({
    x: 0,
    y: Object.fromEntries(yKeys.map((k) => [k, 0])) as Record<YKey, number>,
  }));
  const { state, isActive } = useChartPressState(init);
  const bounds = useSharedValue({ top: 0, bottom: height });

  const readout = useDerivedValue(() => {
    const i = state.matchedIndex.get();
    return i >= 0 && i < readouts.length ? readouts[i] : "";
  });
  const from = useDerivedValue(() => vec(state.x.position.get(), bounds.get().top));
  const to = useDerivedValue(() => vec(state.x.position.get(), bounds.get().bottom));
  useAnimatedReaction(
    () => state.matchedIndex.get(),
    (i, prev) => {
      if (i >= 0 && i !== prev) scheduleOnRN(haptic.selection);
    },
  );

  const ticks = tickIndices(rows.length);
  return (
    <View style={[styles.plot, { height }]} importantForAccessibility="no-hide-descendants">
      <CartesianChart
        data={rows}
        xKey="i"
        yKeys={yKeys}
        padding={{ top: READOUT, left: 0, right: 4, bottom: 0 }}
        domainPadding={bars ? { left: 20, right: 20 } : { left: 6, right: 6, top: 6, bottom: LINE_INSET }}
        domain={{ y: yDomain ?? [0] }}
        chartPressState={state}
        chartPressConfig={{ pan: { activateAfterLongPress: 150 } }}
        onChartBoundsChange={(b) => bounds.set({ top: b.top, bottom: b.bottom })}
        xAxis={{
          font,
          tickValues: ticks,
          formatXLabel: (i) => short[Math.round(i)] ?? "",
          labelColor: ink.label,
          lineWidth: 0,
        }}
        yAxis={[
          {
            font,
            tickCount: 4,
            formatYLabel: (v) => axisLabel(Number(v ?? 0)),
            labelColor: ink.label,
            lineColor: ink.guide,
            linePathEffect: <DashPathEffect intervals={[4, 4]} />,
          },
        ]}
        frame={{ lineWidth: 0 }}
      >
        {({ points, chartBounds, yScale }) => (
          <>
            {children({
              points: points as Record<YKey, PointsArray>,
              chartBounds,
              baseline: Math.min(chartBounds.bottom, yScale(0)),
              animate,
            })}
            {isActive ? (
              <>
                <Line p1={from} p2={to} color={ink.legend} strokeWidth={1} />
                {dots.map((d) => (
                  <Circle key={d.key} cx={state.x.position} cy={state.y[d.key].position} r={4.5} color={d.color} />
                ))}
                {font ? <SkText x={0} y={12} text={readout} font={font} color={readoutColor} /> : null}
              </>
            ) : null}
          </>
        )}
      </CartesianChart>
    </View>
  );
}

const styles = StyleSheet.create({
  plot: { width: "100%" },
});
