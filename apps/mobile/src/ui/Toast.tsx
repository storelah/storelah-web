// A quiet toast: one short line in a small grey pill near the bottom of its box, fading in and out on its own. It
// carries no action (04-DESIGN-SYSTEM.md: no timed UI carrying actions) and never takes a touch. VoiceOver and
// TalkBack hear its words once, when it appears.
import { useEffect } from "react";
import { AccessibilityInfo, StyleSheet } from "react-native";
import Animated from "react-native-reanimated";

import { FADE_OUT, QUICK_FADE_IN } from "./motion";
import { Text } from "./Text";
import { RADII, SPACE, useInk } from "./tokens";

/** How long a toast stays. */
export const TOAST_MS = 2_000;

export function QuietToast({ message, testID }: { message: string; testID?: string }) {
  const ink = useInk();
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
  return (
    <Animated.View
      entering={QUICK_FADE_IN}
      exiting={FADE_OUT}
      pointerEvents="none"
      style={[styles.toast, { backgroundColor: ink.surface2 }]}
      testID={testID}
    >
      <Text variant="caption" tone="ink2" numberOfLines={1} accessible={false}>
        {message}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: "absolute",
    bottom: SPACE.sm,
    alignSelf: "center",
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.xs + 2,
    borderRadius: RADII.pill,
    borderCurve: "continuous",
  },
});
