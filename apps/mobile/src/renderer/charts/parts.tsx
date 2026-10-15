// Small pieces the native charts share: a bar's width from where the buckets landed, the soft track behind each bar
// (web barTrack), the legend naming several series, and the empty state.
import { StyleSheet, View } from "react-native";
import { RoundedRect } from "@shopify/react-native-skia";
import type { ChartBounds, PointsArray } from "victory-native";

import { Text } from "@/ui/Text";
import { RADII, SPACE } from "@/ui/tokens";

import { BAR_MAX_WIDTH, BAR_RADIUS } from "./model";

/** A bar's width: six tenths of the room between buckets (shared by `slots` bars side by side), at most BAR_MAX_WIDTH. */
export function barWidthOf(points: PointsArray, chartBounds: ChartBounds, slots = 1): number {
  const n = points.length;
  const room = n > 1 ? (points[n - 1].x - points[0].x) / (n - 1) : chartBounds.right - chartBounds.left;
  const max = slots > 1 ? Math.max(8, Math.round(BAR_MAX_WIDTH / Math.min(slots, 3))) * slots : BAR_MAX_WIDTH;
  return Math.max(2, Math.min(max, room * 0.6));
}

/** A full-height track behind each bucket's bar, so its height reads against the whole scale. */
export function BarTracks({
  points,
  chartBounds,
  width,
  color,
}: {
  points: PointsArray;
  chartBounds: ChartBounds;
  width: number;
  color: string;
}) {
  const r = Math.min(BAR_RADIUS, width / 2);
  return points.map((p) => (
    <RoundedRect
      key={String(p.xValue)}
      x={p.x - width / 2}
      y={chartBounds.top}
      width={width}
      height={chartBounds.bottom - chartBounds.top}
      r={r}
      color={color}
    />
  ));
}

/** Names each series (or slice) by its colour; `note` follows the name when given (a pie's share). */
export function Legend({ items }: { items: { label: string; color: string; note?: string }[] }) {
  return (
    <View style={styles.legend}>
      {items.map((it, i) => (
        <View key={`${it.label}-${i}`} style={styles.item}>
          <View style={[styles.dot, { backgroundColor: it.color }]} />
          <Text variant="caption" tone="ink2" numberOfLines={1} style={styles.label}>
            {it.label}
          </Text>
          {it.note ? (
            <Text variant="caption" tone="ink3" tabular>
              {it.note}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

export function ChartEmpty({ children }: { children: string }) {
  return (
    <Text variant="label" tone="ink3" style={styles.empty}>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  legend: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: SPACE.md - 4, rowGap: 6 },
  item: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "100%" },
  dot: { width: 8, height: 8, borderRadius: RADII.pill },
  label: { flexShrink: 1 },
  empty: { textAlign: "center", paddingVertical: SPACE.xl },
});
