// The pieces every glance card shares (Home's top sheet, renderer/glance.ts): one title row with the card's title on
// the left and its status in the top-right corner, the big figure under it, and the two kinds of status the corner
// holds. A trend is an arrow and a percentage in green (up) or red (down) with no fill or edge; a status badge is a
// soft tint of the status colour with its words in that colour ("On track", "1 overdue"). The corner is the only place
// a glance card's status goes, and it holds nothing else (no period, no amount).
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Polygon, Polyline } from "react-native-svg";

import { Text } from "@/ui/Text";
import { GLANCE, GLANCE_TEXT, RADII, SPACE, statusLook, TEXT, useInk, type StatusTone } from "@/ui/tokens";

import type { GlanceTrend } from "./glance";

/** The trend arrow's drawn size, and the gap between it and its percentage. */
const ARROW = 18;
const ARROW_GAP = 6;

/** The card's head: its title, and its status (a `Trend` or a `StatusBadge`) centred in the row's top-right corner. */
export function GlanceTitle({ title, status }: { title: string; status?: ReactNode }) {
  return (
    <View style={styles.head}>
      <Text tone="ink2" style={[GLANCE_TEXT.title, styles.title]} numberOfLines={1} accessibilityRole="header">
        {title}
      </Text>
      {status ? <View style={styles.corner}>{status}</View> : null}
    </View>
  );
}

/** The big figure under the head, with an optional quieter word after it on its baseline (" left"). */
export function GlanceFigure({
  value,
  full,
  unit,
  tone,
  testID,
}: {
  value: string;
  /** The figure in full, read by VoiceOver when the drawn one is shortened. */
  full?: string;
  unit?: string;
  tone?: "ink" | "bad";
  testID?: string;
}) {
  return (
    <Text
      tabular
      tone={tone ?? "ink"}
      style={[GLANCE_TEXT.figure, styles.figure]}
      numberOfLines={1}
      accessibilityLabel={full && full !== value ? `${full}${unit ?? ""}` : undefined}
      testID={testID}
    >
      {value}
      {unit ? (
        <Text tone="ink3" style={GLANCE_TEXT.unit}>
          {unit}
        </Text>
      ) : null}
    </Text>
  );
}

/**
 * A change against the period before: the zigzag arrow (up-right for a rise, mirrored down-right for a fall) and the
 * percentage beside it, both in the ok green or the bad red. `label` is what VoiceOver reads ("Up 12% on last month").
 */
export function Trend({ trend, label }: { trend: GlanceTrend; label: string }) {
  const ink = useInk();
  const color = trend.up ? ink.ok : ink.bad;
  return (
    <View style={styles.trend} accessible accessibilityLabel={label} testID="glance-trend">
      <TrendArrow up={trend.up} color={color} />
      <Text tabular style={[GLANCE_TEXT.trend, { color }]} accessible={false} testID="glance-trend-pct">
        {trend.pct}
      </Text>
    </View>
  );
}

/** The bold rounded zigzag with a filled head, in a 24 pt box drawn at 18 pt: round caps and joins, a 3 pt stroke. */
export function TrendArrow({ up, color }: { up: boolean; color: string }) {
  return (
    <Svg width={ARROW} height={ARROW} viewBox="0 0 24 24" testID={up ? "glance-trend-up" : "glance-trend-down"}>
      <Polyline
        points={up ? "3,17 9,11 13,15 19,9" : "3,7 9,13 13,9 19,15"}
        fill="none"
        stroke={color}
        strokeWidth={3}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Polygon
        points={up ? "14.5,6 21,6 21,12.5" : "14.5,18 21,18 21,11.5"}
        fill={color}
        stroke={color}
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/** A status in the corner: the status colour at 10 % behind its words in that colour, fully rounded, no outline. */
export function StatusBadge({ tone, children, testID }: { tone: StatusTone; children: string; testID?: string }) {
  const look = statusLook(tone, useInk());
  return (
    <View style={[styles.badge, { backgroundColor: look.bg }]} testID={testID ?? "glance-status"}>
      <Text tabular numberOfLines={1} style={[TEXT.eyebrow, { color: look.text }]}>
        {children}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // One row GLANCE.head tall at the default text size; larger text grows it.
  head: {
    minHeight: GLANCE.head,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
  },
  title: { flexShrink: 1 },
  corner: { flexShrink: 0, maxWidth: "65%", alignItems: "flex-end" },
  figure: { marginTop: GLANCE.belowHead },
  trend: { flexDirection: "row", alignItems: "center", gap: ARROW_GAP },
  // 4 pt over and under its 16 pt line, held to the row's 22 pt (a point past it at either end).
  badge: {
    flexShrink: 1,
    marginVertical: (GLANCE.head - 24) / 2,
    justifyContent: "center",
    paddingHorizontal: SPACE.sm + 2,
    paddingVertical: SPACE.xs,
    borderRadius: RADII.pill,
  },
});
