// A hidden amount's shimmering bar (`poc.html` `.skel`): the eye covers the salary with it, and Money in on the calendar.
// The page's hairline grey with a white sweep, both in the app's scheme (SKELETON_SWEEP).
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
import { SKELETON_SWEEP, useSchemed, useTheme } from "@/ui/tokens";

const SWEEP_MS = 1600;
const SIZES = {
  big: { width: 112, height: 28, radius: 8 },
  /** Also a calendar day sheet's money in (`poc.html` v88 `.skel.small` in `.tday`). */
  small: { width: 64, height: 16, radius: 6 },
} as const;

export function HiddenBar({ size }: { size: keyof typeof SIZES }) {
  const { width, height, radius } = SIZES[size];
  const reduced = useReducedMotion();
  const line = useTheme().ink.line;
  const shine = useSchemed(SKELETON_SWEEP);
  const sweep = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    sweep.set(withRepeat(withTiming(1, { duration: SWEEP_MS, easing: EASE_UIKIT }), -1, false));
    return () => cancelAnimation(sweep);
  }, [reduced, sweep]);
  const moving = useAnimatedStyle(() => ({ transform: [{ translateX: (sweep.get() * 2 - 1) * width }] }));
  return (
    <View
      style={[styles.bar, { width, height, borderRadius: radius, backgroundColor: line }]}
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
                <Stop offset="0.2" stopColor={shine.color} stopOpacity={0} />
                <Stop offset="0.5" stopColor={shine.color} stopOpacity={shine.opacity} />
                <Stop offset="0.8" stopColor={shine.color} stopOpacity={0} />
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
  bar: { overflow: "hidden" },
});
