// A change against the period before, coloured by what it means (`goodDirection`): spending up is red, workouts up are
// green. The arrow points the way the number moved; the colour says whether that is good. Nothing without a trend.
import { StyleSheet, View } from "react-native";

import { trendOf, type Trend } from "@storelah/shared/widgets/derive";

import { TrendArrow } from "@/renderer/GlanceParts";
import { Text } from "@/ui/Text";
import { GLANCE_TEXT, useInk } from "@/ui/tokens";

const ARROW_GAP = 6;

export const trendSpoken = (t: Trend): string => `${t.direction === "up" ? "Up" : "Down"} ${t.pct}`;

export function TrendIndicator({
  current,
  previous,
  goodDirection = "up",
  label = trendSpoken,
}: {
  current: number;
  previous: number | null | undefined;
  goodDirection?: "up" | "down";
  /** What VoiceOver reads ("Up 8% on last month"). */
  label?: (t: Trend) => string;
}) {
  const ink = useInk();
  const trend = trendOf(current, previous, goodDirection);
  if (!trend) return null;
  const color = trend.tone === "ok" ? ink.ok : ink.bad;
  return (
    <View style={styles.row} accessible accessibilityLabel={label(trend)} testID="trend-indicator">
      <TrendArrow up={trend.direction === "up"} color={color} />
      <Text tabular style={[GLANCE_TEXT.trend, { color }]} accessible={false} testID="trend-pct">
        {trend.pct}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: "row", alignItems: "center", gap: ARROW_GAP } });
