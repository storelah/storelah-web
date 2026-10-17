// "+" on Apps (web BuildAppButton.tsx): arrives spelled out as "Build App +" so it is noticed, then folds into the
// round "+" after FOLD_MS. Tabs keep Apps mounted, so the fold runs on focus: it unfolds again each time Apps is
// opened, and leaving early cancels it. The fold animates only opacity and a short translate toward the "+" (motion
// gate rule 3): the label leaves the layout at once and its exiting animation plays over where it was. The "+" sits
// on the right edge of a right-aligned header item, so it never moves. Under Reduce Motion the label only fades.
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet } from "react-native";
import Animated, { FadeOut, useReducedMotion, withTiming } from "react-native-reanimated";

import { LINKS } from "@/lib/links";
import { label } from "@/ui/copy";
import { Icon } from "@/ui/Icon";
import { EASE_IN_OUT } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { SPACE } from "@/ui/tokens";

/** How long "Build App" stays spelled out each time Apps comes into focus. */
export const FOLD_MS = 1600;
const FOLD_DURATION = 300;

/** Fades the label out while it slides SPACE.sm toward the "+": transform and opacity only. */
function foldOut() {
  "worklet";
  const timing = { duration: FOLD_DURATION, easing: EASE_IN_OUT };
  return {
    initialValues: { opacity: 1, transform: [{ translateX: 0 }] },
    animations: { opacity: withTiming(0, timing), transform: [{ translateX: withTiming(SPACE.sm, timing) }] },
  };
}

const FADE_ONLY = FadeOut.duration(FOLD_DURATION).easing(EASE_IN_OUT);

export function BuildAppButton() {
  const router = useRouter();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(true);

  useFocusEffect(
    useCallback(() => {
      setOpen(true);
      const fold = setTimeout(() => setOpen(false), FOLD_MS);
      return () => clearTimeout(fold);
    }, []),
  );

  return (
    <PressableScale
      onPress={() => router.push(LINKS.build)}
      accessibilityRole="button"
      accessibilityLabel={label("Build App")}
      testID="build-app"
      style={styles.button}
    >
      {open ? (
        <Animated.View exiting={reduced ? FADE_ONLY : foldOut} style={styles.label} testID="build-app-label">
          <Text variant="label" system numberOfLines={1} maxFontSizeMultiplier={1.3}>
            {label("Build App")}
          </Text>
        </Animated.View>
      ) : null}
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
  label: { marginRight: SPACE.xs },
});
