// A hidden amount's shimmering bar (`poc.html` `.skel`): the eye covers the salary with it, and Money in on the calendar.
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { EASE_UIKIT } from "@/ui/motion";
import { COLORS, SKELETON_SHINE, SKELETON_SHINE_OPACITY } from "@/ui/tokens";

const SWEEP_MS = 1600;
const SIZES = {
  big: { width: 112, height: 28, radius: 8 },
  small: { width: 64, height: 16, radius: 6 },
  /** A calendar day sheet's money in (`poc.html` v88 `.skel.small` in `.tday`). */
  pill: { width: 64, height: 16, radius: 8 },
} as const;

export function HiddenBar({ size }: { size: keyof typeof SIZES }) {
  const { width, height, radius } = SIZES[size];
  const reduced = useReducedMotion();
  const sweep = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    sweep.set(withRepeat(withTiming(1, { duration: SWEEP_MS, easing: EASE_UIKIT }), -1, false));
    return () => cancelAnimation(sweep);
  }, [reduced, sweep]);
  const moving = useAnimatedStyle(() => ({ transform: [{ translateX: (sweep.get() * 2 - 1) * width }] }));
  return (
    <View
      style={[styles.bar, { width, height, borderRadius: radius }]}
      accessible
      accessibilityRole="image"
      accessibilityLabel="Amount hidden"
      testID="hidden-bar"
    >
      {reduced ? null : (
        <Animated.View style={[StyleSheet.absoluteFill, moving]}>
          <Svg width={width} height={height}>
            <Defs>
              <LinearGradient id="shine" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0.2" stopColor={SKELETON_SHINE} stopOpacity={0} />
                <Stop offset="0.5" stopColor={SKELETON_SHINE} stopOpacity={SKELETON_SHINE_OPACITY} />
                <Stop offset="0.8" stopColor={SKELETON_SHINE} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Rect width={width} height={height} fill="url(#shine)" />
          </Svg>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { backgroundColor: COLORS.line, overflow: "hidden" },
});
