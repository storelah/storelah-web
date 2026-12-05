import { useEffect } from "react";
import { StyleSheet, type DimensionValue, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { EASE_IN_OUT } from "./motion";
import { RADII, useInk, useTheme } from "./tokens";

export type SkeletonProps = {
  width?: DimensionValue;
  height?: DimensionValue;
  radius?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

const PULSE_MS = 900;
const PULSE_LOW = 0.5;

/**
 * A placeholder block that pulses its opacity while content loads; static under Reduce Motion. On the page it takes the
 * scheme's skeleton grey (board `--sk`: #ececef, #34343a in dark); on a ground of its own (a colour card, the dark band)
 * the ink's `surface2`, so it reads there alike.
 */
export function Skeleton({ width = "100%", height = 16, radius = RADII.sm, style, testID }: SkeletonProps) {
  const fill = useSkeletonFill();
  const reduced = useReducedMotion();
  const opacity = useSharedValue(1);

  useEffect(() => {
    if (reduced) {
      opacity.set(1);
      return;
    }
    opacity.set(withRepeat(withTiming(PULSE_LOW, { duration: PULSE_MS, easing: EASE_IN_OUT }), -1, true));
    return () => cancelAnimation(opacity);
  }, [reduced, opacity]);

  const animated = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.block, { width, height, borderRadius: radius, backgroundColor: fill }, style, animated]}
      testID={testID}
    />
  );
}

/** A skeleton's grey where it's drawn (see Skeleton), for a bar drawn another way: SkeletonPage's ring, a band of it. */
export function useSkeletonFill(): string {
  const ink = useInk();
  const theme = useTheme();
  return ink === theme.ink ? theme.skeleton.fill : ink.surface2;
}

const styles = StyleSheet.create({
  block: { borderCurve: "continuous" },
});
