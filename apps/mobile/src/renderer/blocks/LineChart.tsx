// A small line of one figure over time (a lift's heaviest set each week): the points joined in ink, the latest one a
// dot, over a hairline baseline, with the first and the last point's labels under it in grey. The range runs from a
// little under the lowest point to the highest, so a slow climb shows; its peak is the best there was, so nothing else
// marks it. One point is a dot alone; no points are "Nothing yet".
import { useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Svg, { Circle, Line, Polyline } from "react-native-svg";

import { Text } from "@/ui/Text";
import { TEXT, useInk, WIDGET } from "@/ui/tokens";

import { EmptyLine } from "./EmptyLine";

export type LineChartProps = {
  values: number[];
  /** Under the first and the last point. */
  labels: { first: string; last: string };
  /** The plot's height, without the labels under it. */
  height: number;
  accessibilityLabel: string;
  emptyText?: string;
  testID?: string;
};

const L = WIDGET.line;

export function LineChart({ values, labels, height, accessibilityLabel, emptyText, testID }: LineChartProps) {
  const ink = useInk();
  const [width, setWidth] = useState(0);
  if (values.length === 0) return <EmptyLine text={emptyText} testID="line-chart-empty" />;
  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width));
  const n = values.length;
  const hi = Math.max(...values);
  const lo = Math.min(...values);
  // A flat line sits in the middle; else the lowest point a tenth of the span above the floor.
  const span = hi - lo;
  const floor = span > 0 ? lo - span * L.headroom : lo - 1;
  const top = span > 0 ? hi : lo + 1;
  const x = (i: number) => L.inset + (n > 1 ? (i / (n - 1)) * (width - 2 * L.inset) : (width - 2 * L.inset) / 2);
  const y = (v: number) => L.inset + (1 - (v - floor) / (top - floor)) * (height - 2 * L.inset);
  const points = values.map((v, i) => `${x(i).toFixed(2)},${y(v).toFixed(2)}`).join(" ");
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel} testID={testID ?? "line-chart"}>
      <View style={{ height }} onLayout={onLayout} testID="line-chart-plot">
        {width > 0 ? (
          <Svg width={width} height={height}>
            <Line x1={0} x2={width} y1={height - 0.5} y2={height - 0.5} stroke={ink.line} strokeWidth={1} />
            {n > 1 ? (
              <Polyline
                points={points}
                fill="none"
                stroke={ink.ink}
                strokeWidth={L.stroke}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ) : null}
            <Circle testID="line-chart-last" cx={x(n - 1)} cy={y(values[n - 1])} r={L.dot} fill={ink.ink} />
          </Svg>
        ) : null}
      </View>
      <View style={styles.axis}>
        <Text tone="ink3" style={TEXT.caption} numberOfLines={1}>
          {n > 1 ? labels.first : ""}
        </Text>
        <Text tone="ink3" style={TEXT.caption} numberOfLines={1}>
          {labels.last}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  axis: { marginTop: WIDGET.line.labelGap, flexDirection: "row", justifyContent: "space-between" },
});
