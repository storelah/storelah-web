// The live session's controls, shared by the Voice screen and the held sheet: the round mic toggle and the five-bar
// level beside it (web VoiceSession.tsx / HeldCaptureDrawer.tsx `Level`).
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { COLORS } from "@/ui/tokens";

const BAR_HEIGHT = 24;
const SHAPE = [0.45, 0.75, 1, 0.75, 0.45] as const;
/** A reading every ~100 ms: each bar glides to the next one in about that time. */
const LEVEL_MS = 110;

/** Five bars that rise with the mic level (0..1), the middle one tallest, so the person sees they are being heard. */
export function Level({ level, testID = "voice-level" }: { level: number; testID?: string }) {
  const l = Math.min(1, level * 4);
  return (
    <View
      style={styles.level}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Microphone level"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(l * 100) }}
      testID={testID}
    >
      {SHAPE.map((s, i) => (
        <Bar key={i} height={Math.max(4 / BAR_HEIGHT, s * l)} />
      ))}
    </View>
  );
}

function Bar({ height }: { height: number }) {
  const reduced = useReducedMotion();
  const h = useSharedValue(height);
  useEffect(() => {
    h.set(reduced ? height : withTiming(height, { duration: LEVEL_MS, easing: Easing.linear }));
  }, [height, reduced, h]);
  // Scaled, not resized: the bar's frame never changes, so the row never re-lays out.
  const style = useAnimatedStyle(() => ({ transform: [{ scaleY: h.get() }], opacity: 0.35 + 0.65 * h.get() }));
  return <Animated.View style={[styles.bar, style]} />;
}

/** The mic toggle: on, the ink mic on a surface; off, the crossed mic in red. */
export function MicToggle({
  on,
  onPress,
  disabled,
  testID = "voice-mic",
}: {
  on: boolean;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
}) {
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityLabel="Microphone"
      accessibilityHint={on ? "Mutes the microphone" : "Turns the microphone back on"}
      accessibilityState={{ checked: on, disabled }}
      testID={testID}
      style={[styles.mic, on ? styles.micOn : styles.micOff, disabled ? styles.dim : null]}
    >
      <Icon name={on ? "mic" : "micOff"} size={20} tone={on ? "ink" : "bad"} strokeWidth={1.8} />
    </PressableScale>
  );
}

const MIC = 44;

const styles = StyleSheet.create({
  level: { flexDirection: "row", alignItems: "center", gap: 3, height: BAR_HEIGHT },
  bar: { width: 3, height: BAR_HEIGHT, borderRadius: 1.5, backgroundColor: COLORS.ink },
  mic: { width: MIC, height: MIC, borderRadius: MIC / 2, alignItems: "center", justifyContent: "center" },
  micOn: { backgroundColor: COLORS.surface },
  micOff: { backgroundColor: COLORS.surface2 },
  dim: { opacity: 0.4 },
});
