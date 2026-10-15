// "+" on Apps (web BuildAppButton.tsx): arrives spelled out as "Build App +" so it is noticed, then folds into the
// round "+" after FOLD_MS. Tabs keep Apps mounted, so the fold runs on focus: it unfolds again each time Apps is
// opened, and leaving early cancels it. Only the label's own box changes; under Reduce Motion it folds without the slide.
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback } from "react";
import { StyleSheet } from "react-native";
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

import { LINKS } from "@/lib/links";
import { Icon } from "@/ui/Icon";
import { EASE_IN_OUT } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { SPACE } from "@/ui/tokens";

/** How long "Build App" stays spelled out each time Apps comes into focus. */
export const FOLD_MS = 1600;
const FOLD_DURATION = 300;
/** Wide enough for "Build App" at the largest Dynamic Type the header allows; the label clips inside it. */
const LABEL_MAX = 96;

export function BuildAppButton() {
  const router = useRouter();
  const reduced = useReducedMotion();
  const open = useSharedValue(1);

  useFocusEffect(
    useCallback(() => {
      open.set(1);
      open.set(withDelay(FOLD_MS, withTiming(0, { duration: reduced ? 0 : FOLD_DURATION, easing: EASE_IN_OUT })));
      return () => cancelAnimation(open);
    }, [open, reduced]),
  );

  const label = useAnimatedStyle(() => ({
    maxWidth: open.get() * LABEL_MAX,
    marginRight: open.get() * SPACE.xs,
    opacity: open.get(),
  }));

  return (
    <PressableScale
      onPress={() => router.push(LINKS.build)}
      accessibilityRole="button"
      accessibilityLabel="Build App"
      testID="build-app"
      style={styles.button}
    >
      <Animated.View style={[styles.label, label]}>
        <Text variant="label" system numberOfLines={1} maxFontSizeMultiplier={1.3}>
          Build App
        </Text>
      </Animated.View>
      <Icon name="add" size={24} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    minWidth: 44,
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: SPACE.sm,
  },
  label: { overflow: "hidden" },
});
