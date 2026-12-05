// A card that swipes left to one Done (board v113, round 88, `.n-sw`; the founder, 5 Dec: "sliding the cards on the
// notification page shows 'later' AND 'done'. it should slide smoothly and it shows 'done' after. Nothing else"). The
// card follows the finger to the left. Let go past 50 pt and it rests open, 84 over, showing Done behind its right end
// (76 wide, the card's 16 corners, the ink with the page's colour for words); short of that it eases back. Let go past
// 40% of its width, or tap Done, and it is done: the card slides out to the left (220 ms), the list closes up over its
// place (180 ms, the gap above it too) and only then is it marked done, which offers the undo ring. A right swipe
// closes it, as does a tap elsewhere (the list's, which owns `revealed`, so one card is open at a time). Under Reduce
// Motion it still follows the finger, but opens and closes at once, and done it fades out instead of sliding. Done
// paints nothing at rest, so there's no second colour behind the card's corners.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, type LayoutChangeEvent } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { haptic } from "@/ui/haptics";
import { EASE_OUT, EASE_PAGER, KEEP_UNDER_REDUCE_MOTION } from "@/ui/motion";
import { Text } from "@/ui/Text";
import { FONTS } from "@/ui/tokens";

/**
 * The swipe (board v113): past 50 pt it rests open, 84 over (Done's 76 and the 8 before it); past 40% of the card's width
 * it is done. Done's size; the card's slide out, and the list closing up after it, 20 ms before the slide ends.
 */
export const SWIPE = {
  reveal: 50,
  open: 84,
  full: 0.4,
  width: 76,
  radius: 16,
  slideMs: 220,
  closeAt: 200,
  closeMs: 180,
  /** Under Reduce Motion: the fade in place of the slide. */
  fadeMs: 200,
  /** A card still listed this long after it was done (its write did nothing) comes back. */
  backMs: 1000,
} as const;

export function SwipeRow({
  done,
  revealed,
  reduced,
  onReveal,
  gap,
  testID,
  children,
}: {
  /** Done's colours and what it does once the card has gone; left out, the card doesn't swipe. */
  done?: { fill: string; ink: string; onDone: () => void };
  revealed: boolean;
  reduced: boolean;
  onReveal: (on: boolean) => void;
  /** The room above the card in its list, closed with its place. */
  gap: number;
  testID?: string;
  children: ReactNode;
}) {
  const x = useSharedValue(0);
  const from = useSharedValue(0);
  const width = useSharedValue(0);
  const height = useSharedValue(0);
  const fade = useSharedValue(1);
  // Its place while it closes up: its height (frozen once done) and how much of the gap above it is gone.
  const shut = useSharedValue(-1);
  const lift = useSharedValue(0);
  // Done once it has gone: nothing moves it again until it is drawn afresh.
  const gone = useSharedValue(false);
  // Marked done; still listed `backMs` later (its write did nothing), it is drawn afresh.
  const [ended, setEnded] = useState(false);
  const [round, setRound] = useState(0);
  const on = !!done;
  const onDone = done?.onDone;

  // Closed from outside (a tap elsewhere, a scroll, another card): back it goes. Opening is the finger's own.
  useEffect(() => {
    if (revealed || gone.get()) return;
    x.set(withTiming(0, { duration: reduced ? 0 : 200, easing: EASE_PAGER }));
  }, [revealed, reduced, x, gone]);

  useEffect(() => {
    if (!ended) return;
    const back = setTimeout(() => {
      gone.set(false);
      x.set(0);
      fade.set(1);
      shut.set(-1);
      lift.set(0);
      setEnded(false);
      setRound((r) => r + 1);
    }, SWIPE.backMs);
    return () => clearTimeout(back);
  }, [ended, gone, x, fade, shut, lift]);
  const finish = useCallback(() => {
    onDone?.();
    setEnded(true);
  }, [onDone]);
  const leave = useCallback(() => {
    if (gone.get()) return;
    gone.set(true);
    const over = (finished?: boolean) => {
      "worklet";
      if (finished) scheduleOnRN(finish);
    };
    if (reduced) {
      fade.set(
        withTiming(0, { duration: SWIPE.fadeMs, easing: EASE_OUT, reduceMotion: KEEP_UNDER_REDUCE_MOTION }, over),
      );
      return;
    }
    const close = { duration: SWIPE.closeMs, easing: EASE_PAGER };
    x.set(withTiming(-width.get() * 1.1, { duration: SWIPE.slideMs, easing: EASE_PAGER }));
    shut.set(height.get());
    shut.set(withDelay(SWIPE.closeAt, withTiming(0, close, over)));
    lift.set(withDelay(SWIPE.closeAt, withTiming(gap, close)));
  }, [reduced, finish, gone, fade, x, width, shut, height, lift, gap]);
  const settle = useCallback(
    (open: boolean) => {
      if (open) haptic.selection();
      onReveal(open);
    },
    [onReveal],
  );

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .withTestId(`${testID ?? "swipe"}-pan`)
        .enabled(on)
        .activeOffsetX([-8, 8])
        .failOffsetY([-10, 10])
        .onBegin(() => {
          from.set(x.get());
        })
        .onStart(() => {
          // This card takes the open place: any other open one closes.
          scheduleOnRN(onReveal, true);
        })
        .onUpdate((e) => {
          x.set(Math.min(0, from.get() + e.translationX));
        })
        .onEnd((e) => {
          const to = Math.min(0, from.get() + e.translationX);
          if (to < -width.get() * SWIPE.full) {
            scheduleOnRN(leave);
            return;
          }
          const open = to < -SWIPE.reveal;
          x.set(withTiming(open ? -SWIPE.open : 0, { duration: reduced ? 0 : 200, easing: EASE_PAGER }));
          scheduleOnRN(settle, open);
        }),
    [on, reduced, onReveal, settle, leave, testID, x, from, width],
  );
  const front = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }], opacity: fade.get() }));
  // Done shows only where the card has moved off it, and goes as the card slides away.
  const behind = useAnimatedStyle(() => ({ opacity: x.get() < 0 && shut.get() < 0 && fade.get() === 1 ? 1 : 0 }));
  const place = useAnimatedStyle(() =>
    shut.get() < 0 ? { marginTop: 0 } : { height: shut.get(), marginTop: -lift.get(), overflow: "hidden" },
  );
  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      width.set(e.nativeEvent.layout.width);
      height.set(e.nativeEvent.layout.height);
    },
    [width, height],
  );
  return (
    <Animated.View key={round} style={place} onLayout={onLayout} testID={testID}>
      {done ? (
        <Animated.View
          style={[styles.behind, behind]}
          pointerEvents={revealed ? "box-none" : "none"}
          // Closed, VoiceOver reaches Done through the card's own action instead.
          accessibilityElementsHidden={!revealed}
          importantForAccessibility={revealed ? "auto" : "no-hide-descendants"}
          testID={testID ? `${testID}-behind` : undefined}
        >
          <Pressable
            onPress={leave}
            accessibilityRole="button"
            accessibilityLabel="Done"
            style={({ pressed }) => [styles.done, { backgroundColor: done.fill, opacity: pressed ? 0.85 : 1 }]}
            testID={testID ? `${testID}-done` : undefined}
          >
            <Text style={[styles.words, { color: done.ink }]} numberOfLines={1}>
              Done
            </Text>
          </Pressable>
        </Animated.View>
      ) : null}
      <GestureDetector gesture={pan}>
        <Animated.View style={front}>{children}</Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // Behind the card's right end, as tall as the card.
  behind: { position: "absolute", top: 0, right: 0, bottom: 0, width: SWIPE.width },
  done: {
    flex: 1,
    borderRadius: SWIPE.radius,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  // SemiBold 15/20 (`.n-done`: 600 15px/20px).
  words: { fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 20 },
});
