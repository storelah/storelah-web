// A budget's line as a glance (Home's top sheet; the app page draws the full CartesianPlot): the running total up to
// today ending in a dot, beside the even pace from nothing to the budget, over two faint guides, with the first day,
// today and the last day under it. No scrubbing: a glance is read, not handled; the card above it says it in words.
import { useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Svg, { Circle, Line, Polyline } from "react-native-svg";

import { Text } from "@/ui/Text";
import { SPACE, TYPE, useInk } from "@/ui/tokens";

/** The plot's height, without the day labels under it. */
export const GLANCE_PLOT_HEIGHT = 58;
/** A today label closer than this to either end would run into the end's label: it is left out. */
const LABEL_ROOM = 28;

export type GlancePlotProps = {
  /** The running total per day, null after today. */
  actual: readonly (number | null)[];
  /** Where the even pace ends (the budget). */
  paceEnd: number;
  /** The value at the top of the plot. */
  top: number;
  color: string;
  labels: { first: string; today: string; last: string };
};

export function GlancePlot({ actual, paceEnd, top, color, labels }: GlancePlotProps) {
  const ink = useInk();
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width));
  const h = GLANCE_PLOT_HEIGHT;
  const n = actual.length;
  const x = (i: number) => (n > 1 ? (i / (n - 1)) * width : 0);
  const y = (v: number) => h - (top > 0 ? Math.min(1, Math.max(0, v / top)) : 0) * h;
  const shown = actual.flatMap((v, i) => (v == null ? [] : [{ i, v }]));
  const last = shown.at(-1);
  const points = shown.map((p) => `${x(p.i).toFixed(2)},${y(p.v).toFixed(2)}`).join(" ");
  const todayX = last ? x(last.i) : 0;
  const todayLabel = last && todayX > LABEL_ROOM && todayX < width - LABEL_ROOM;

  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <View style={styles.plot} onLayout={onLayout} testID="glance-plot">
        {width > 0 ? (
          <Svg width={width} height={h}>
            <Line x1={0} x2={width} y1={0.25} y2={0.25} stroke={ink.line} strokeWidth={0.5} />
            <Line x1={0} x2={width} y1={h / 2} y2={h / 2} stroke={ink.line} strokeWidth={0.5} />
            <Line x1={0} y1={h} x2={width} y2={y(paceEnd)} stroke={ink.ink3} strokeWidth={1.5} strokeLinecap="round" />
            {shown.length > 1 ? (
              <Polyline
                points={points}
                fill="none"
                stroke={color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ) : null}
            {last ? <Circle cx={x(last.i)} cy={y(last.v)} r={2} fill={color} /> : null}
          </Svg>
        ) : null}
      </View>
      <View style={styles.axis}>
        <Text tone="ink3" style={styles.label} numberOfLines={1}>
          {labels.first}
        </Text>
        {todayLabel ? (
          <Text tone="ink3" style={[styles.label, styles.today, { left: todayX - LABEL_ROOM }]} numberOfLines={1}>
            {labels.today}
          </Text>
        ) : null}
        <Text tone="ink3" style={[styles.label, styles.last]} numberOfLines={1}>
          {labels.last}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  plot: { height: GLANCE_PLOT_HEIGHT, marginTop: SPACE.sm },
  axis: { marginTop: SPACE.xs, flexDirection: "row", justifyContent: "space-between" },
  label: { fontSize: TYPE.xs, lineHeight: 12 },
  today: { position: "absolute", top: 0, width: LABEL_ROOM * 2, textAlign: "center" },
  last: { textAlign: "right" },
});
