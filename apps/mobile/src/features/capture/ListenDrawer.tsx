// Touch and hold the mic (`poc.html` v70 micHoldOpen, .mic-drawer): held MIC_HOLD_MS, a drawer rises out of the mic
// over the dimmed page (the dim is Veil.tsx's): its handle, "Listening" with a light passing through it and the time,
// the words as they are said (Title 1, 28/34), the voice as it is heard, and "Release to send". Letting go folds it
// back down into the mic and the capture is sent (store/dock.ts).
//
// The phone has no live speech-to-text yet, so the words line holds "Start talking" (LiveWords) until a backend of its
// own gives it words.
//
// It takes no touches (pointerEvents none): the finger that holds the mic keeps its press however the drawer rises
// over it, and nothing under it can end the hold.
import { StyleSheet, View, useWindowDimensions } from "react-native";
import Animated, { Easing, Keyframe, useReducedMotion } from "react-native-reanimated";

import { ShinyWord, LiveWords, useElapsed } from "@/features/home/Listening";
import { MIC_OFFSET } from "@/features/shell/FloatingTabBar";
import { FADE_IN, FADE_OUT } from "@/ui/motion";
import { Text } from "@/ui/Text";
import { FONTS, MIC_DRAWER, MIC_DRAWER_SHADOW, useSchemed } from "@/ui/tokens";

import type { VoiceMeter } from "./meter";
import { WaveBars } from "./Waveform";

/** The drawer's sides' inset from the screen's, and its gap over the dock. */
export const DRAWER_SIDE = 10;
export const DRAWER_GAP = 12;
/**
 * It rises out of the mic, growing from a small card and a little past its size; and folds back down into it. It grows
 * from under the mic, MIC_OFFSET right of the screen's middle (board v92: `transform-origin: calc(50% + 76px) 100%`).
 */
export const DRAWER_IN_MS = 280;
export const DRAWER_OUT_MS = 260;
const PAD_X = 20;
const WAVE_HEIGHT = 36;

const DRAWER_IN = new Keyframe({
  0: { opacity: 0, transform: [{ translateY: 56 }, { scale: 0.6 }] },
  100: { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }], easing: Easing.bezier(0.2, 0.9, 0.25, 1.05) },
}).duration(DRAWER_IN_MS);
const DRAWER_OUT = new Keyframe({
  0: { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] },
  100: { opacity: 0, transform: [{ translateY: 64 }, { scale: 0.18 }], easing: Easing.bezier(0.4, 0, 0.6, 1) },
}).duration(DRAWER_OUT_MS);

/** "Listening" in the drawer: the headline role (17/22 semibold). */
const DRAWER_WORD = { fontSize: 17, lineHeight: 22 };

export function ListenDrawer({ meter, bottom }: { meter: Pick<VoiceMeter, "levels" | "shift">; bottom: number }) {
  const look = useSchemed(MIC_DRAWER);
  const reduced = useReducedMotion();
  const time = useElapsed();
  const { width: screen } = useWindowDimensions();
  const wave = Math.max(1, screen - DRAWER_SIDE * 2 - PAD_X * 2);
  return (
    <Animated.View
      pointerEvents="none"
      // Under Reduce Motion it only fades in and out where it stands.
      entering={reduced ? FADE_IN : DRAWER_IN}
      exiting={reduced ? FADE_OUT : DRAWER_OUT}
      accessibilityLabel="Listening"
      testID="mic-drawer"
      style={[
        styles.drawer,
        { bottom, backgroundColor: look.bg, transformOrigin: [screen / 2 - DRAWER_SIDE + MIC_OFFSET, "100%", 0] },
      ]}
    >
      <View style={[styles.grab, { backgroundColor: look.grab }]} />
      <View style={styles.head}>
        <ShinyWord text="Listening" base={look.faint} light={look.ink} role={DRAWER_WORD} style={styles.word} />
        <Text tabular accessibilityLabel={`Recording for ${time}`} style={[styles.time, { color: look.ink3 }]}>
          {time}
        </Text>
      </View>
      <LiveWords style={{ ...styles.live, color: look.ink }} placeholder={look.faint} />
      <WaveBars meter={meter} width={wave} height={WAVE_HEIGHT} color={look.ink} />
      <Text style={[styles.hint, { color: look.ink3 }]}>Release to send</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // `.mic-drawer`: 10 in from the sides, 8 20 16, 12 apart, radius 28, growing from its foot's middle (the mic).
  drawer: {
    position: "absolute",
    left: DRAWER_SIDE,
    right: DRAWER_SIDE,
    gap: 12,
    paddingTop: 8,
    paddingHorizontal: PAD_X,
    paddingBottom: 16,
    borderRadius: 28,
    borderCurve: "continuous",
    boxShadow: MIC_DRAWER_SHADOW,
    transformOrigin: "50% 100%",
  },
  grab: { alignSelf: "center", width: 36, height: 5, borderRadius: 3 },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" },
  word: { fontFamily: FONTS.semibold, fontSize: 17, lineHeight: 22 },
  time: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
  // `.mic-live`: Title 1, 28/34, at least three lines' worth of room.
  live: { minHeight: 102, fontFamily: FONTS.regular, fontSize: 28, lineHeight: 34, letterSpacing: -0.4 },
  hint: { textAlign: "center", fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
});
