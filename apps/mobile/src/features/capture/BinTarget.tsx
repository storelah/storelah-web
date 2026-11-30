// A view a filed capture card can fly into (web `data-bin-target`): it registers its window box under the app's slug
// while its screen is focused (store/bin-targets.ts), measures itself on layout, and pulses when a card lands in it
// (the pulse is driven from the card's flight, fly.ts; here it is only applied, as a scale on the UI thread). Home's
// posters register as `poster`, with their figure as the `aim` a capture's chip is tossed at (board v92).
import { useFocusEffect } from "expo-router";
import { useCallback, useRef, type ReactNode, type RefObject } from "react";
import type { StyleProp, View, ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";

import { nextBinTargetId, useBinTargets } from "@/store/bin-targets";

/** The view a ref holds now, read when it is measured. */
const viewOf = (ref: RefObject<View | null> | undefined): View | null => ref?.current ?? null;

export function BinTarget({
  slug,
  kind,
  aim,
  style,
  testID,
  children,
}: {
  /** The app this view stands for. */
  slug: string;
  /** Home's poster: a capture's chip is tossed into it. */
  kind?: "poster";
  /** The part of it a chip is aimed at, measured with it. */
  aim?: RefObject<View | null>;
  style?: StyleProp<ViewStyle>;
  testID?: string;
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
      if (!(width > 0 && height > 0)) return;
      const rect = { x, y, width, height };
      const at = viewOf(aim);
      if (!at) return useBinTargets.getState().setRect(slug, mine, rect);
      at.measureInWindow((ax, ay, aw, ah) =>
        useBinTargets
          .getState()
          .setRect(slug, mine, rect, aw > 0 && ah > 0 ? { x: ax, y: ay, width: aw, height: ah } : null),
      );
    });
  }, [slug, aim]);

  // Registered only while the screen is focused: a tab or page left behind keeps its views mounted, out of sight.
  useFocusEffect(
    useCallback(() => {
      const mine = nextBinTargetId();
      id.current = mine;
      useBinTargets.getState().register(slug, { id: mine, rect: null, kind, aim: null, pulse, measure });
      measure();
      return () => {
        id.current = 0;
        useBinTargets.getState().unregister(slug, mine);
      };
    }, [slug, kind, pulse, measure]),
  );

  const pulsed = useAnimatedStyle(() => ({ transform: [{ scale: pulse.get() }] }));

  return (
    <Animated.View ref={ref} collapsable={false} onLayout={measure} style={[style, pulsed]} testID={testID}>
      {children}
    </Animated.View>
  );
}
