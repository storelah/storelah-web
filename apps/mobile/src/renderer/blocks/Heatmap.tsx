// A GitHub-style heatmap: one column per week (Monday on top), each day a square in the green ramp by its level
// (0..3; -1 is a day still to come, left blank), month names along the top. `fit` either keeps the squares' size and
// shows as many of the latest weeks as the width holds ({ cell, gap }), or shows the latest `columns` weeks stretched
// to the width ({ columns, gap }). No day with activity is "Nothing yet". `scale` adds "Less ▢▢▢▢ More" under it.
// A calendar month is the same grid turned: one column per weekday, its weeks top to bottom, the weekday initials
// along the top (`months` labels any column), as many rows as its columns hold.
import { useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Svg, { Rect, Text as SvgText } from "react-native-svg";

import { heatColumnsFor } from "@storelah/shared/widgets/derive";

import { Text } from "@/ui/Text";
import { FONTS, HEAT_RAMP, TEXT, TYPE, useInk, useThemedStyles, WIDGET, type ThemeLook } from "@/ui/tokens";

import { EmptyLine } from "./EmptyLine";

export type HeatmapFit = { cell: number; gap: number } | { columns: number; gap: number };

export type HeatmapProps = {
  columns: number[][];
  months: { col: number; label: string }[];
  fit: HeatmapFit;
  scale?: boolean;
  accessibilityLabel: string;
  emptyText?: string;
  testID?: string;
  /** Told the width the map has, once laid out (a card that draws only the weeks that fit counts them from it). */
  onWidth?: (width: number) => void;
};

const H = WIDGET.heat;
const DAYS = 7;

/** The columns drawn at `width` (the latest ones) and each square's size. */
export function heatLayout(width: number, total: number, fit: HeatmapFit): { count: number; cell: number } {
  if ("cell" in fit)
    return { count: Math.max(0, Math.min(total, heatColumnsFor(width, fit.cell, fit.gap))), cell: fit.cell };
  const count = Math.max(0, Math.min(total, fit.columns));
  return { count, cell: count > 0 ? (width - (count - 1) * fit.gap) / count : 0 };
}

export function Heatmap({
  columns,
  months,
  fit,
  scale = false,
  accessibilityLabel,
  emptyText,
  testID,
  onWidth,
}: HeatmapProps) {
  const ink = useInk();
  const ramp = useThemedStyles(heatRamp);
  const [width, setWidth] = useState(0);
  const active = columns.some((col) => col.some((v) => v > 0));
  if (!active) return <EmptyLine text={emptyText} testID="heatmap-empty" />;

  const onLayout = (e: LayoutChangeEvent) => {
    setWidth(e.nativeEvent.layout.width);
    onWidth?.(e.nativeEvent.layout.width);
  };
  const { count, cell } = width > 0 ? heatLayout(width, columns.length, fit) : { count: 0, cell: 0 };
  const offset = columns.length - count;
  const shown = columns.slice(offset);
  const step = cell + fit.gap;
  const big = cell > H.bigCell;
  const band = big ? H.monthBand : H.monthBandSmall;
  const radius = big ? H.radius : H.radiusSmall;
  const drawnWidth = count > 0 ? count * cell + (count - 1) * fit.gap : 0;
  const rows = columns.reduce((most, col) => Math.max(most, col.length), 0) || DAYS;
  const height = band + rows * cell + (rows - 1) * fit.gap;

  return (
    <View style={styles.wrap} onLayout={onLayout} testID={testID ?? "heatmap"}>
      <View accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel}>
        {count > 0 ? (
          <Svg width={drawnWidth} height={height}>
            {months
              .filter((m) => m.col >= offset)
              .map((m) => (
                <SvgText
                  key={`m${m.col}`}
                  testID="heatmap-month"
                  x={(m.col - offset) * step}
                  y={band - H.monthBase}
                  fontFamily={FONTS.regular}
                  fontSize={TYPE.sm}
                  fill={ink.ink3}
                >
                  {m.label}
                </SvgText>
              ))}
            {shown.map((col, c) =>
              col.map((v, r) =>
                v < 0 ? null : (
                  <Rect
                    key={`${c}-${r}`}
                    testID={`heat-${v}`}
                    x={c * step}
                    y={band + r * step}
                    width={cell}
                    height={cell}
                    rx={radius}
                    fill={ramp[Math.min(ramp.length - 1, v)]}
                  />
                ),
              ),
            )}
          </Svg>
        ) : (
          <View style={{ height }} />
        )}
      </View>
      {scale ? (
        <View
          style={styles.scale}
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          testID="heatmap-scale"
        >
          <Text tone="ink3" style={[TEXT.caption, styles.less]}>
            Less
          </Text>
          {ramp.map((fill) => (
            <View key={fill} style={[styles.swatch, { backgroundColor: fill }]} />
          ))}
          <Text tone="ink3" style={[TEXT.caption, styles.more]}>
            More
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * The ramp in the scheme: an empty day in the page's hairline grey and the fullest in its green, so neither glares on the
 * dark page; the two greens between are the same in both.
 */
const heatRamp = (t: ThemeLook): readonly string[] =>
  t.dark ? [t.ink.line, HEAT_RAMP[1], HEAT_RAMP[2], t.ink.ok] : HEAT_RAMP;

const styles = StyleSheet.create({
  wrap: { alignSelf: "stretch" },
  scale: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 4, marginTop: 8 },
  swatch: { width: H.scaleCell, height: H.scaleCell, borderRadius: H.scaleRadius },
  less: { marginRight: 2 },
  more: { marginLeft: 2 },
});
