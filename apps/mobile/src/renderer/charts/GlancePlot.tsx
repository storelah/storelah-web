// A budget's line as a glance (Home's top sheet; the app page draws the full CartesianPlot), compact: a 40 pt plot of the
// running total up to today ending in a 4 pt dot, beside the dashed even pace from nothing to the budget (bottom left
// to top right), over two guides (the top and the middle), with the first day, today (under the dot) and the last day
// under it. No scrubbing: a glance is read, not handled; the card above it says it in words.
import { useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Svg, { Circle, Line, Polyline } from "react-native-svg";

import { REFERENCE_ON_DARK } from "@storelah/shared/theme/chart";

import { Text } from "@/ui/Text";
import { GLANCE_PACE, onDark, TEXT, useInk } from "@/ui/tokens";

/** The plot's height, without the day labels under it. */
export const GLANCE_PLOT_HEIGHT = 40;
/** The plot's room under the line above it, and the day labels' under the plot. */
const ABOVE = 6;
const BELOW = 2;
/** The even pace's dash and width (the reference's 4 / 4 at 1.5 pt). */
const PACE_DASH = "4 4";
const PACE_WIDTH = 1.5;
/**
 * Room inside the Svg's edges, which clip: across, the end dot's radius (it covers half the 2 px line and its round
 * cap), so a dot on the first or last day shows whole; up and down, half the line, so a line along 0 (days with no
 * spending) or along the top keeps its full stroke. The guides sit on the top and middle of that span.
 */
const INSET = 2;
const INSET_Y = 1;
/** A today label closer than this to either end would run into the end's label: it is left out. */
const LABEL_ROOM = 28;

export type GlancePlotProps = {
  /** The running total per day, null after today. */
  actual: readonly (number | null)[];
  /** Where the even pace ends (the budget). */
  paceEnd: number;
  /** Whether the even-pace line is dashed (paceDash: drawn at the glance's own 4 / 4); undefined draws it solid. */
  paceDash?: readonly number[];
  /** The value at the top of the plot. */
  top: number;
  color: string;
  /**
   * The even-pace line's colour on a colour card: its own reference ink (chartInk(true).reference), so it reads on the
   * fill. Undefined on a plain card: the sheet's GLANCE_PACE grey.
   */
  reference?: string;
  labels: { first: string; today: string; last: string };
};

export function GlancePlot({ actual, paceEnd, paceDash, top, color, reference, labels }: GlancePlotProps) {
  const ink = useInk();
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width));
  const h = GLANCE_PLOT_HEIGHT;
  const n = actual.length;
  const x = (i: number) => INSET + (n > 1 ? (i / (n - 1)) * (width - 2 * INSET) : 0);
  // 0 sits INSET_Y above the bottom edge, the top INSET_Y below the top one and the days INSET in from each side.
  const y = (v: number) => h - INSET_Y - (top > 0 ? Math.min(1, Math.max(0, v / top)) : 0) * (h - 2 * INSET_Y);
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
            <Line x1={0} x2={width} y1={y(top)} y2={y(top)} stroke={ink.line} strokeWidth={1} />
            <Line x1={0} x2={width} y1={y(top / 2)} y2={y(top / 2)} stroke={ink.line} strokeWidth={1} />
            <Line
              x1={x(0)}
              y1={y(0)}
              x2={width - INSET}
              y2={y(paceEnd)}
              // A target, not data: a light neutral, thin and dashed, under the running total.
              // On a dark page the dark reference; on a colour card its on-colour ink; else the sheet's grey.
              stroke={onDark(ink) ? REFERENCE_ON_DARK : (reference ?? GLANCE_PACE)}
              strokeWidth={PACE_WIDTH}
              strokeLinecap={paceDash ? "butt" : "round"}
              strokeDasharray={paceDash ? PACE_DASH : undefined}
            />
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
            {last ? <Circle cx={x(last.i)} cy={y(last.v)} r={INSET} fill={color} /> : null}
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
  plot: { height: GLANCE_PLOT_HEIGHT, marginTop: ABOVE },
  axis: { marginTop: BELOW, flexDirection: "row", justifyContent: "space-between" },
  // The caption role's 12/16, in the axis's grey.
  label: TEXT.caption,
  today: { position: "absolute", top: 0, width: LABEL_ROOM * 2, textAlign: "center" },
  last: { textAlign: "right" },
});
