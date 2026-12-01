// The heat scale's native look, shared by the month heatmap (calendar) and the year and hour heatmaps (web
// heat-scale.ts heatStyle and each component's Legend). Which shade a value gets is @storelah/shared/render/heat-scale's
// (heatThresholds, heatLevel); what a shade looks like is tokens.ts heatShade.
import { useCallback } from "react";
import { StyleSheet, View } from "react-native";

import { heatLegendLabels } from "@storelah/shared/render/heat-scale";

import { Text } from "@/ui/Text";
import { SPACE, TYPE, heatShade, useAppTheme, useInk, type HeatShade } from "@/ui/tokens";

import { wellOn } from "./card-ink";

/** The shade of a level above 0 on this card (`fill` for a colour card), or null for an empty cell. */
export function useHeatShade(fill: string | undefined): (level: number, count: number) => HeatShade | null {
  const theme = useAppTheme();
  const ink = useInk();
  return useCallback(
    (level: number, count: number) =>
      level > 0
        ? heatShade(
            level,
            count,
            { data: theme.data, dataInk: theme.dataInk, surface: wellOn(ink), ink2: ink.ink2 },
            fill,
          )
        : null,
    [theme.data, theme.dataInk, ink, fill],
  );
}

/** "Less", an empty swatch, one swatch per step labelled with its lowest value ("1.2K+", or "1", "2", "3", "4+" for counts), "More". */
export function HeatLegend({
  steps,
  fmt,
  fill,
  swatch = 14,
  whole = false,
}: {
  steps: number[];
  fmt: (v: number) => string;
  fill?: string;
  swatch?: number;
  /** Counts: consecutive steps read as their own number (1, 2, 3, 4+) instead of "1+", "2+". */
  whole?: boolean;
}) {
  const labels = heatLegendLabels(steps, fmt, whole);
  const ink = useInk();
  const shade = useHeatShade(fill);
  const box = { width: swatch, height: swatch };
  return (
    <View
      style={styles.legend}
      accessible
      accessibilityLabel={`Shades from none to ${fmt(steps[steps.length - 1] ?? 0)} or more`}
      testID="heat-legend"
    >
      <Text variant="caption" tone="ink3" style={styles.word}>
        Less
      </Text>
      <View style={styles.swatch}>
        <View
          style={[
            styles.box,
            box,
            { backgroundColor: wellOn(ink), borderColor: ink.line, borderWidth: StyleSheet.hairlineWidth },
          ]}
        />
        <Text variant="caption" tone="ink3" tabular style={styles.small}>
          0
        </Text>
      </View>
      {steps.map((_, i) => (
        <View key={i} style={styles.swatch}>
          <View style={[styles.box, box, { backgroundColor: shade(i + 1, steps.length)?.bg }]} />
          <Text variant="caption" tone="ink3" tabular style={styles.small}>
            {labels[i]}
          </Text>
        </View>
      ))}
      <Text variant="caption" tone="ink3" style={styles.word}>
        More
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  legend: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", columnGap: 6, rowGap: SPACE.sm },
  word: { fontSize: TYPE.xs, paddingBottom: 1 },
  swatch: { alignItems: "center", gap: SPACE.xs },
  box: { borderRadius: 4, borderCurve: "continuous" },
  small: { fontSize: TYPE.xs },
});
