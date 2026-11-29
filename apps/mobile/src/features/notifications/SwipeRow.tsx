// A card that swipes left to show its actions (founder, 30 Nov: Notifications' cards get Later and Done with Undo; not
// drawn on the board, so it keeps the gesture Home's old Messages rows had). A left swipe past 50 pt, or a 500 ms hold,
// slides the card over to show its actions behind its right end, each 76 wide, 8 apart, radius 16 and as tall as the
// card; a right swipe past 30 hides them, as does a tap elsewhere (the list's, which owns `revealed`, so only one card
// shows its actions at a time). Under Reduce Motion nothing slides: a hold shows the actions at once. The actions paint
// nothing at rest, so there's no second colour behind the card's corners.
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { EASE_PAGER } from "@/ui/motion";
import { Text } from "@/ui/Text";
import { FONTS } from "@/ui/tokens";

/** The swipe (the board's 50 px to show, 30 back), the hold, and each action's size. */
export const SWIPE = { reveal: 50, hide: 30, holdMs: 500, width: 76, gap: 8, radius: 16 };

export type SwipeAction = {
  key: string;
  label: string;
  fill: string;
  ink: string;
  /** `at` is the action's own view, for a menu to open by it. */
  onPress: (at: View | null) => void;
};

/** How far the card slides to show `n` actions: each with the gap before it. */
export const revealWidth = (n: number) => n * (SWIPE.width + SWIPE.gap);

export function SwipeRow({
  actions,
  revealed,
  reduced,
  onReveal,
  testID,
  children,
}: {
  /** Empty: the card doesn't swipe. */
  actions: readonly SwipeAction[];
  revealed: boolean;
  reduced: boolean;
  onReveal: (on: boolean) => void;
  testID?: string;
  children: ReactNode;
}) {
  const x = useSharedValue(0);
  const shown = useSharedValue(0);
  const width = revealWidth(actions.length);
  useEffect(() => {
    const t = { duration: reduced ? 0 : 200, easing: EASE_PAGER };
    x.set(withTiming(revealed ? -width : 0, t));
    shown.set(withTiming(revealed ? 1 : 0, t));
  }, [revealed, reduced, width, x, shown]);
  const on = actions.length > 0;
  const pan = useMemo(
    () =>
      Gesture.Pan()
        .withTestId(`${testID ?? "swipe"}-pan`)
        .enabled(on && !reduced)
        .activeOffsetX([-8, 8])
        .failOffsetY([-10, 10])
        .onEnd((e) => {
          if (e.translationX < -SWIPE.reveal) scheduleOnRN(onReveal, true);
          else if (e.translationX > SWIPE.hide) scheduleOnRN(onReveal, false);
        }),
    [on, reduced, onReveal, testID],
  );
  const hold = useMemo(
    () =>
      Gesture.LongPress()
        .withTestId(`${testID ?? "swipe"}-hold`)
        .enabled(on)
        .minDuration(SWIPE.holdMs)
        .onStart(() => scheduleOnRN(onReveal, true)),
    [on, onReveal, testID],
  );
  const gesture = useMemo(() => Gesture.Exclusive(pan, hold), [pan, hold]);
  const front = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  const back = useAnimatedStyle(() => ({ opacity: shown.get() }));
  const refs = useRef<Record<string, View | null>>({});
  return (
    <View testID={testID}>
      {on ? (
        <Animated.View style={[styles.actions, back]} pointerEvents={revealed ? "box-none" : "none"}>
          {actions.map((a) => (
            <View key={a.key} ref={(v) => void (refs.current[a.key] = v)} collapsable={false} style={styles.slot}>
              <Pressable
                onPress={() => a.onPress(refs.current[a.key] ?? null)}
                accessibilityRole="button"
                accessibilityLabel={a.label}
                style={({ pressed }) => [styles.action, { backgroundColor: a.fill, opacity: pressed ? 0.85 : 1 }]}
                testID={testID ? `${testID}-${a.key}` : undefined}
              >
                <Text style={[styles.words, { color: a.ink }]} numberOfLines={1}>
                  {a.label}
                </Text>
              </Pressable>
            </View>
          ))}
        </Animated.View>
      ) : null}
      <GestureDetector gesture={gesture}>
        <Animated.View style={front}>{children}</Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  // Behind the card's right end: the actions in a row, 8 apart, as tall as the card.
  actions: { position: "absolute", top: 0, right: 0, bottom: 0, flexDirection: "row", gap: SWIPE.gap },
  slot: { width: SWIPE.width },
  action: {
    flex: 1,
    borderRadius: SWIPE.radius,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  // White SemiBold 15/20.
  words: { fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 20 },
});
