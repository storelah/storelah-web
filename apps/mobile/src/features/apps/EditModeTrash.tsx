// The bar at the bottom of the Apps screen while the grid is in edit mode (web AppsGrid's trash bar): a trash an app is
// dragged onto to delete it, a line saying what a drop does, and Done. It takes the floating tab bar's place (the shell
// hides the bar meanwhile). The trash reports where it is on screen to the drag (a shared value), measured once it
// has settled and again each time a card is picked up.
import { useCallback, useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  FadeInDown,
  FadeOutDown,
  useAnimatedStyle,
  useReducedMotion,
  withSpring,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/ui/Button";
import { Icon } from "@/ui/Icon";
import { EASE_OUT, SPRING_SETTLE } from "@/ui/motion";
import { Text } from "@/ui/Text";
import { COLORS, SPACE } from "@/ui/tokens";

import type { TrashRect } from "./useEditMode";

const TRASH = 64;
/** How much the trash grows while a card is over it. */
const TRASH_HOVER = 1.25;
/** The bar's entrance, after which the trash is where it stays. */
const ENTER_MS = 250;

/** How much room the bar takes over the bottom safe-area inset: the scroll content pads by this so nothing hides. */
export const TRASH_BAR_HEIGHT = TRASH + SPACE.sm + 18 + SPACE.md + 44 + SPACE.lg + SPACE.md;

export function trashCaption(dragging: boolean, overTrash: boolean) {
  if (!dragging) return "Drag an app here to delete it";
  return overTrash ? "Release to delete" : "Drop here to delete";
}

export function EditModeTrash({
  dragging,
  overTrash,
  onDone,
  trash,
}: {
  dragging: boolean;
  overTrash: boolean;
  onDone: () => void;
  trash: SharedValue<TrashRect | null>;
}) {
  const { bottom } = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const target = useRef<View>(null);

  const measure = useCallback(() => {
    target.current?.measureInWindow((x, y, width, height) => {
      if (width) trash.set({ x, y, width, height });
    });
  }, [trash]);

  // Measured after the entrance has played, and each time a card is picked up (a rotation may have moved it).
  useEffect(() => {
    const t = setTimeout(measure, ENTER_MS + 50);
    return () => {
      clearTimeout(t);
      trash.set(null);
    };
  }, [measure, trash]);
  useEffect(() => {
    if (dragging) measure();
  }, [dragging, measure]);

  const grow = useAnimatedStyle(() => ({
    transform: [{ scale: withSpring(overTrash && !reduced ? TRASH_HOVER : 1, SPRING_SETTLE) }],
  }));

  return (
    <Animated.View
      entering={reduced ? undefined : FadeInDown.duration(ENTER_MS).easing(EASE_OUT)}
      exiting={reduced ? undefined : FadeOutDown.duration(200).easing(EASE_OUT)}
      testID="edit-trash-bar"
      style={[styles.bar, { paddingBottom: bottom + SPACE.md }]}
    >
      {/* Measured on a plain view: the animated one inside it only scales. */}
      <View
        ref={target}
        collapsable={false}
        onLayout={measure}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        testID="edit-trash"
      >
        <Animated.View style={[styles.trash, overTrash && styles.trashHot, grow]}>
          <Icon name="delete" size={26} tone={overTrash ? "onStrong" : "ink2"} strokeWidth={1.8} />
        </Animated.View>
      </View>
      <Text variant="caption" tone={overTrash ? "bad" : "ink3"} accessibilityLiveRegion="polite">
        {trashCaption(dragging, overTrash)}
      </Text>
      <Button label="Done" variant="secondary" onPress={onDone} testID="edit-done" style={styles.done} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    gap: SPACE.sm,
    paddingTop: SPACE.md,
    backgroundColor: COLORS.bg,
    borderTopColor: COLORS.line,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  trash: {
    width: TRASH,
    height: TRASH,
    borderRadius: TRASH / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.surface2,
  },
  trashHot: { backgroundColor: COLORS.bad },
  done: { minWidth: 120, marginTop: SPACE.xs },
});
