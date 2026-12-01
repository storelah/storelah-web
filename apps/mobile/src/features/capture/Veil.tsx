// The recording veil (`poc.html` v70 .mic-veil; web CaptureDock: the page blurs and steps back while recording): after a
// tap on the mic anywhere but Home's app pages (whose band turns into the listening card instead), it fades in as the
// finger lifts, so the words, the waveform and "Tap to send" always land on a quiet page, and leaves as soon as the
// recording ends. While the mic is held it is the dim under the drawer instead (`.mic-dim`). It sits between the tab
// screens and the floating bar (app/(tabs)/_layout.tsx renders it just before the bar), so the mic stays sharp and
// tappable on top of it, and it swallows touches meant for the page underneath: a recording is ended by the mic,
// never by brushing a row.
//
// A preview's change (ChangeByVoice.tsx) records over the preview's own Modal: the veil stands in for the preview's dim
// there (the board's `.svmic .mic-veil`), on Home's app pages too, whose band then leaves the voice to the preview.
//
// Blurred glass on iOS; a near-opaque wash on Android and under Reduce Transparency. Only its opacity animates; the
// blur itself never does (04-DESIGN-SYSTEM.md "Motion gate" 3).
import { BlurView } from "expo-blur";
import { Platform, StyleSheet, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";

import { useReduceTransparency } from "@/features/shell/useReduceTransparency";
import { useDockListening } from "@/store/dock";
import { useHomeBand } from "@/store/home";
import { EASE_OUT, KEEP_UNDER_REDUCE_MOTION } from "@/ui/motion";
import { MIC_DIM, useSchemed, VEIL_LOOK } from "@/ui/tokens";

import { usePreviewOwnsVoice } from "./aimed-previews";

/** How long the veil takes to fade in; the waveform waits this long before it follows (web VEIL_IN_S). */
export const VEIL_IN_MS = 120;
/** How long it takes to clear when the recording ends: the page is back at once. */
export const VEIL_OUT_MS = 150;
/** The dim under the held mic's drawer comes and goes in this long. */
export const DIM_MS = 200;

const VEIL_IN = FadeIn.duration(VEIL_IN_MS).easing(EASE_OUT).reduceMotion(KEEP_UNDER_REDUCE_MOTION);
const VEIL_OUT = FadeOut.duration(VEIL_OUT_MS).easing(EASE_OUT).reduceMotion(KEEP_UNDER_REDUCE_MOTION);
const DIM_IN = FadeIn.duration(DIM_MS).easing(EASE_OUT).reduceMotion(KEEP_UNDER_REDUCE_MOTION);
const DIM_OUT = FadeOut.duration(DIM_MS).easing(EASE_OUT).reduceMotion(KEEP_UNDER_REDUCE_MOTION);

export function DockVeil() {
  const listening = useDockListening();
  const reduceTransparency = useReduceTransparency();
  // Home's app pages keep their page while recording: the band turns into the listening card instead.
  const band = useHomeBand();
  const previewVoice = usePreviewOwnsVoice();
  const veil = useSchemed(VEIL_LOOK);
  if (listening === "drawer") {
    return (
      <Animated.View
        entering={DIM_IN}
        exiting={DIM_OUT}
        style={[StyleSheet.absoluteFill, styles.dim]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        testID="dock-dim"
      />
    );
  }
  if (listening !== "listening" || (band && !previewVoice)) return null;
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
      {glass ? (
        <BlurView intensity={50} tint={veil.tint} style={StyleSheet.absoluteFill} testID="dock-veil-blur" />
      ) : null}
      <View
        style={[StyleSheet.absoluteFill, { backgroundColor: glass ? veil.wash : veil.solid }]}
        testID="dock-veil-wash"
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  dim: { backgroundColor: MIC_DIM },
});
