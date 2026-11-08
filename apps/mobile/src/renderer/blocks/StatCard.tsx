// The one card every widget is drawn in: the grey flat card (no border, radius 20, 14/16 inset), its title top left
// and its status in the top-right corner, the big figure, then the visual (children) and a grey line under it. `bare`
// drops the card (a list drawn straight on the page); `empty` draws "Nothing yet" in place of the visual.
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { GlanceFigure, GlanceTitle } from "@/renderer/GlanceParts";
import { Text } from "@/ui/Text";
import { GLANCE_TEXT, useInk, WIDGET } from "@/ui/tokens";

import { EmptyLine } from "./EmptyLine";

export type StatCardProps = {
  title: string;
  /** The corner: a TrendIndicator, StatusBadge or StatusNote. */
  status?: ReactNode;
  value?: string;
  /** The figure in full, read by VoiceOver when the drawn one is shortened. */
  valueFull?: string;
  /** The quieter word after the figure (" left", " workouts"). */
  unit?: string;
  valueTone?: "ink" | "bad";
  /** Beside the figure, on its right and level with its foot (an inline chart). */
  aside?: ReactNode;
  /** The grey line under the visual ("of RM 3,000 · 10 days left"). */
  subtitle?: string;
  empty?: boolean;
  emptyText?: string;
  bare?: boolean;
  /** The visual sits closer over the figure or title (a list of rows, a small heatmap): half the usual gap. */
  tight?: boolean;
  children?: ReactNode;
  testID?: string;
};

export function StatCard({
  title,
  status,
  value,
  valueFull,
  unit,
  valueTone,
  aside,
  subtitle,
  empty = false,
  emptyText,
  bare = false,
  tight = false,
  children,
  testID,
}: StatCardProps) {
  const ink = useInk();
  const figure =
    value != null ? (
      <GlanceFigure value={value} full={valueFull} unit={unit} tone={valueTone} testID="stat-value" />
    ) : null;
  const body = empty ? <EmptyLine text={emptyText} /> : children;
  return (
    <View style={bare ? null : [styles.card, { backgroundColor: ink.surface }]} testID={testID ?? "stat-card"}>
      <GlanceTitle title={title} status={status} />
      {aside && !empty ? (
        <View style={styles.inline}>
          <View style={styles.inlineFigure}>{figure}</View>
          {aside}
        </View>
      ) : (
        figure
      )}
      {body ? <View style={tight ? styles.bodyTight : styles.body}>{body}</View> : null}
      {subtitle ? (
        <Text tone="ink3" style={[GLANCE_TEXT.line, styles.subtitle]} numberOfLines={1} testID="stat-subtitle">
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: WIDGET.card.radius,
    borderCurve: "continuous",
    paddingHorizontal: WIDGET.card.padX,
    paddingVertical: WIDGET.card.padY,
  },
  inline: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" },
  inlineFigure: { flexShrink: 1 },
  body: { marginTop: WIDGET.card.bodyGap },
  bodyTight: { marginTop: WIDGET.card.bodyGapTight },
  subtitle: { marginTop: WIDGET.card.subtitleGap },
});
