// Notifications' background (board v103 `.notif-tex`, rounds 76 and 79): a still grid of 40 pt hairlines, 1 pt in the
// ink at 7%, behind the title only. It runs from the top of the screen to where the switch's strip starts, at full
// strength until 36 above that and gone by it; under the content, so never on the cards. Nothing moves. Decoration,
// hidden from VoiceOver.
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Svg, { Defs, LinearGradient, Path, Stop } from "react-native-svg";

import { useShelfInk } from "@/ui/tokens";

/** The grid (`nt-g1`: 40 pt cells, 1 pt lines on each cell's far edge; the ink at 7%) and its fade (board: 70 of 106). */
export const TITLE_GRID = { cell: 40, line: 1, share: 0.07, fade: 36 };

/** The lines as one path, `width` by `height`: each 1 pt line on a cell's far edge, as the board's pattern draws it. */
export function gridPath(width: number, height: number): string {
  const { cell } = TITLE_GRID;
  let d = "";
  for (let x = cell; x <= width; x += cell) d += `M${x - 0.5} 0V${height}`;
  for (let y = cell; y <= height; y += cell) d += `M0 ${y - 0.5}H${width}`;
  return d;
}

/** The grid, `height` tall up from the foot of its box (where the switch starts); nothing while that isn't known. */
export function TitleGrid({ height }: { height: number }) {
  const shelf = useShelfInk();
  const { width } = useWindowDimensions();
  if (height <= 0) return null;
  const solid = Math.max(0, height - TITLE_GRID.fade) / height;
  return (
    <View
      pointerEvents="none"
      style={[styles.grid, { height }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="notifications-grid"
    >
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id="notifications-grid-fade" x1={0} y1={0} x2={0} y2={height} gradientUnits="userSpaceOnUse">
            <Stop offset={0} stopColor={shelf.ink} stopOpacity={TITLE_GRID.share} />
            <Stop offset={solid} stopColor={shelf.ink} stopOpacity={TITLE_GRID.share} />
            <Stop offset={1} stopColor={shelf.ink} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Path
          d={gridPath(width, height)}
          stroke="url(#notifications-grid-fade)"
          strokeWidth={TITLE_GRID.line}
          fill="none"
        />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  // Up from the foot of the box it is in (the list's top, which ends where the switch starts) to the screen's top.
  grid: { position: "absolute", bottom: 0, left: 0, right: 0, overflow: "hidden" },
});
