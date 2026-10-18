// A view a filed capture card can fly into (web `data-bin-target`): it registers its window box under the app's slug
// while its screen is focused (store/bin-targets.ts), measures itself on layout, and pulses when a card lands in it
// (the pulse is driven from the card's flight, fly.ts; here it is only applied, as a scale on the UI thread).
import { useFocusEffect } from "expo-router";
import { useCallback, useRef, type ReactNode } from "react";
import type { StyleProp, View, ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";

import { nextBinTargetId, useBinTargets } from "@/store/bin-targets";

export function BinTarget({
  slug,
  style,
  children,
}: {
  /** The app this view stands for. */
  slug: string;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const ref = useRef<View>(null);
  const pulse = useSharedValue(1);
  /** The live registration's id, 0 while there is none (blurred or unmounted). */
  const id = useRef(0);

  const measure = useCallback(() => {
    const mine = id.current;
    if (!mine) return;
    ref.current?.measureInWindow((x, y, width, height) => {
      if (width > 0 && height > 0) useBinTargets.getState().setRect(slug, mine, { x, y, width, height });
    });
  }, [slug]);

  // Registered only while the screen is focused: a tab or page left behind keeps its views mounted, out of sight.
  useFocusEffect(
    useCallback(() => {
      const mine = nextBinTargetId();
      id.current = mine;
      useBinTargets.getState().register(slug, { id: mine, rect: null, pulse, measure });
      measure();
      return () => {
        id.current = 0;
        useBinTargets.getState().unregister(slug, mine);
      };
    }, [slug, pulse, measure]),
  );

  const pulsed = useAnimatedStyle(() => ({ transform: [{ scale: pulse.get() }] }));

  return (
    <Animated.View ref={ref} collapsable={false} onLayout={measure} style={[style, pulsed]}>
      {children}
    </Animated.View>
  );
}
