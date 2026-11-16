// The mic's faces (`poc.html` v70 .orb): a white disc in the middle of the dock, the same on every page and in the dark,
// with the wave glyph in ink (its four bars, the orb's own: meter.ts ORB_BARS); recording after a tap it is the stop
// button, a rounded ink square on the same disc. Decorative: the button around it carries the label ("Record", "Stop
// and send").
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";
import Svg, { Rect } from "react-native-svg";

import { QUICK_FADE_IN } from "@/ui/motion";
import { MIC } from "@/ui/tokens";

import { ORB_BARS, ORB_BAR_W, orbBar } from "./meter";

/** The glyph's box on a 52 pt disc (`.orb .lens svg`: 44 of its 100-unit drawing). */
const GLYPH = 44 / 52;
/** The stop square's side and corner on a 52 pt disc (`.orb .stopsq`: 16, 4). */
const SQUARE = 16 / 52;
const CORNER = 4 / 52;

/** The white disc the mic is drawn on, with its faint lift. */
export function MicDisc({ size, children }: { size: number; children: ReactNode }) {
  return (
    <View
      style={[styles.disc, { width: size, height: size, borderRadius: size / 2 }]}
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      testID="dock-mic-disc"
    >
      {children}
    </View>
  );
}

/** The wave glyph: the orb's four rounded bars, at rest. */
export function MicGlyph({ size }: { size: number }) {
  const side = size * GLYPH;
  return (
    <Svg width={side} height={side} viewBox="0 0 100 100" testID="dock-mic-glyph">
      {ORB_BARS.map((_, i) => {
        const bar = orbBar(i, 0);
        return (
          <Rect key={i} x={bar.x} y={bar.y} width={bar.width} height={bar.height} rx={ORB_BAR_W / 2} fill={MIC.ink} />
        );
      })}
    </Svg>
  );
}

/** The stop button's face: a rounded ink square, fading in where the glyph was. */
export function StopFace({ size }: { size: number }) {
  const side = size * SQUARE;
  return (
    <Animated.View
      entering={QUICK_FADE_IN}
      style={[styles.square, { width: side, height: side, borderRadius: size * CORNER }]}
      testID="dock-stop-face"
    />
  );
}

const styles = StyleSheet.create({
  disc: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: MIC.disc,
    boxShadow: MIC.shadow,
  },
  square: { backgroundColor: MIC.ink, borderCurve: "continuous" },
});
