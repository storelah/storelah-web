// A card waiting to be shown (`poc.html` v70 `.df-under`, `.sk`, the founder's of 16 Nov): the skeleton of a card, never
// a blank one: its app's name, a title, a badge and its buttons as soft bars, with a light sweeping across them every
// 1.4 s. Under Reduce Motion the bars stand still in their grey. `ShimmerBar` is one such bar, for any skeleton that
// has the shape of what's coming; all of one card's bars share one sweep.
import { useEffect, useState } from "react";
import {
  StyleSheet,
  View,
  type DimensionValue,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { useUpNextInk, type UpNextInk } from "./tokens";

/** One sweep of the light across a bar (`poc.html` sksweep). */
export const SHIMMER_MS = 1400;

/** The sweep's place, 0 to 1, again and again; still at 0 under Reduce Motion. */
export function useShimmer(): SharedValue<number> {
  const still = useReducedMotion();
  const p = useSharedValue(0);
  useEffect(() => {
    if (still) {
      p.set(0);
      return;
    }
    p.set(withRepeat(withTiming(1, { duration: SHIMMER_MS, easing: Easing.linear }), -1, false));
    return () => cancelAnimation(p);
  }, [p, still]);
  return p;
}

/**
 * One soft bar. The light is a band three times the bar's width sweeping from its left to its right (`poc.html`'s 300%
 * gradient moving from 100% to 0), drawn only once the bar knows its width.
 */
export function ShimmerBar({
  width,
  height,
  radius,
  sweep,
  ink,
  style,
}: {
  width?: DimensionValue;
  height: number;
  radius: number;
  sweep: SharedValue<number>;
  ink: UpNextInk;
  style?: StyleProp<ViewStyle>;
}) {
  const still = useReducedMotion();
  const [w, setW] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setW(Math.round(e.nativeEvent.layout.width));
  const light = useAnimatedStyle(() => ({ transform: [{ translateX: (sweep.get() - 1) * 2 * w }] }), [w]);
  return (
    <View
      onLayout={onLayout}
      style={[
        styles.bar,
        width === undefined ? null : { width },
        { height, borderRadius: radius, backgroundColor: ink.sk },
        style,
      ]}
    >
      {!still && w > 0 ? (
        <Animated.View
          style={[
            styles.light,
            {
              width: 3 * w,
              experimental_backgroundImage: `linear-gradient(90deg, ${ink.sk} 0%, ${ink.sk} 40%, ${ink.skHi} 50%, ${ink.sk} 60%, ${ink.sk} 100%)`,
            },
            light,
          ]}
        />
      ) : null}
    </View>
  );
}

/** The skeleton of an Up next card: its app's name, a title, a badge, and its row of buttons. */
export function SkeletonCard({ style, testID }: { style?: StyleProp<ViewStyle>; testID?: string }) {
  const ink = useUpNextInk();
  const sweep = useShimmer();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.card, { backgroundColor: ink.card, borderColor: ink.rim }, style]}
      testID={testID}
    >
      <ShimmerBar width="30%" height={12} radius={6} sweep={sweep} ink={ink} />
      <ShimmerBar width="80%" height={22} radius={8} sweep={sweep} ink={ink} />
      <ShimmerBar width="40%" height={22} radius={8} sweep={sweep} ink={ink} />
      <View style={styles.row}>
        <ShimmerBar height={48} radius={16} sweep={sweep} ink={ink} style={styles.grow} />
        <ShimmerBar height={48} radius={16} sweep={sweep} ink={ink} style={styles.grow} />
        <ShimmerBar width={84} height={48} radius={16} sweep={sweep} ink={ink} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { overflow: "hidden", borderCurve: "continuous" },
  light: { position: "absolute", left: 0, top: 0, bottom: 0 },
  // `.df-under`: 24 round, a 1 pt outline, 18 / 16 / 16 in, 12 between its bars.
  card: {
    gap: 12,
    paddingTop: 18,
    paddingHorizontal: 16,
    paddingBottom: 16,
    borderWidth: 1,
    borderRadius: 24,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  row: { flexDirection: "row", gap: 8, marginTop: 4 },
  grow: { flex: 1 },
});
