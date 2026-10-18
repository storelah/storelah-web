// The recording veil (web CaptureDock: the page blurs and steps back while recording): it fades in on the tap itself,
// so the waveform and "Tap to send" always land on a quiet page, and leaves as soon as the recording ends. It sits
// between the tab screens and the floating bar (app/(tabs)/_layout.tsx renders it just before the bar), so the orb
// stays sharp and tappable on top of it, and it swallows touches meant for the page underneath: a recording is ended
// by the orb, never by brushing a row.
//
// Blurred glass on iOS; a near-opaque wash on Android and under Reduce Transparency. Only its opacity animates; the
// blur itself never does (04-DESIGN-SYSTEM.md "Motion gate" 3).
import { BlurView } from "expo-blur";
import { Platform, StyleSheet, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";

import { useReduceTransparency } from "@/features/shell/useReduceTransparency";
import { useDockPhase } from "@/store/dock";
import { useHomeFocused } from "@/store/home";
import { EASE_OUT, KEEP_UNDER_REDUCE_MOTION } from "@/ui/motion";
import { VEIL } from "@/ui/tokens";

/** How long the veil takes to fade in; the waveform waits this long before it follows (web VEIL_IN_S). */
export const VEIL_IN_MS = 120;
/** How long it takes to clear when the recording ends: the page is back at once. */
export const VEIL_OUT_MS = 150;

const VEIL_IN = FadeIn.duration(VEIL_IN_MS).easing(EASE_OUT).reduceMotion(KEEP_UNDER_REDUCE_MOTION);
const VEIL_OUT = FadeOut.duration(VEIL_OUT_MS).easing(EASE_OUT).reduceMotion(KEEP_UNDER_REDUCE_MOTION);

export function DockVeil() {
  const recording = useDockPhase() === "recording";
  const reduceTransparency = useReduceTransparency();
  // Home keeps its page while recording: its band turns into the listening card instead.
  const home = useHomeFocused();
  if (!recording || home) return null;
  const glass = Platform.OS === "ios" && !reduceTransparency;
  return (
    <Animated.View
      entering={VEIL_IN}
      exiting={VEIL_OUT}
      style={StyleSheet.absoluteFill}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="dock-veil"
    >
      {glass ? <BlurView intensity={50} tint="light" style={StyleSheet.absoluteFill} testID="dock-veil-blur" /> : null}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: glass ? VEIL.wash : VEIL.solid }]} />
    </Animated.View>
  );
}
