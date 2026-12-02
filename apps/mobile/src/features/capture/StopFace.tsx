// The mic's faces (board v92, round 68 .orb): at rest a round white glass piece beside the dock's capsule
// (shell/DockGlass.tsx) with Phosphor's Microphone (Regular, 24, a 1.5 line) in the dock's ink, as the bell in front
// (board v110, round 81: "turn to similar colour to the black icons"); recording or held, the circle fills brand blue:
// after a tap it is the stop button, a rounded white square, and while held it keeps the microphone, in white.
// Decorative: the button around it carries the label ("Record", "Stop and send").
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";
import Svg, { Path, Rect } from "react-native-svg";

import { DockGlass } from "@/features/shell/DockGlass";
import { iconStroke } from "@/ui/Icon";
import { QUICK_FADE_IN } from "@/ui/motion";
import { DOCK, MIC, useSchemed } from "@/ui/tokens";

/** The microphone's box (`.orb .lens svg`: 24). */
export const MIC_GLYPH = 24;
/** The stop square's side and corner (`.orb .stopsq`: 16, 4). */
export const STOP_SQUARE = 16;
const STOP_CORNER = 4;

/** The blue disc the mic is drawn on while it records or is held (`MIC.disc`), with no lift. */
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

/** Phosphor's Microphone, Regular (the board's own drawing): the dock's ink on the glass, white on the disc. */
export function MicGlyph({ color }: { color: string }) {
  return (
    <View testID="dock-mic-glyph">
      <Svg
        width={MIC_GLYPH}
        height={MIC_GLYPH}
        viewBox="0 0 24 24"
        fill="none"
        stroke={color}
        strokeWidth={iconStroke(MIC_GLYPH)}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <Rect x={8.25} y={2.25} width={7.5} height={13.5} rx={3.75} />
        <Path d="M5.25 12a6.75 6.75 0 0 0 13.5 0M12 18.75v3" />
      </Svg>
    </View>
  );
}

/** The mic at rest: its round glass piece with the microphone in the dock's ink. */
export function MicRest({ size }: { size: number }) {
  const look = useSchemed(DOCK);
  return (
    <View
      style={[styles.rest, { width: size, height: size }]}
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      testID="dock-mic-rest"
    >
      <DockGlass radius={size / 2} testID="dock-mic-glass" />
      <MicGlyph color={look.on} />
    </View>
  );
}

/** The stop button's face: a rounded white square, fading in where the glyph was. */
export function StopFace() {
  return (
    <Animated.View
      entering={QUICK_FADE_IN}
      style={[styles.square, { width: STOP_SQUARE, height: STOP_SQUARE, borderRadius: STOP_CORNER }]}
      testID="dock-stop-face"
    />
  );
}

const styles = StyleSheet.create({
  disc: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: MIC.disc,
  },
  rest: { alignItems: "center", justifyContent: "center" },
  square: { backgroundColor: MIC.ink, borderCurve: "continuous" },
});
