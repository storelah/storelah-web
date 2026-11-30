// An app page swipes sideways to the next app in the shelf's order (board v93, round 50; `poc.html` pgd): the page
// follows the finger, giving only a little past the first or last app; let go past a quarter of the width, or 40 pt
// made fast, it goes to that app's page on the same tab, which slides in 64 pt as it fades in (260 ms); a short drag
// springs back. It never starts in the left 24 pt (the stack's own back swipe), in Settings, with one app, or in
// something that scrolls sideways by itself: those hold it back through `PageSwipeContext` (ui/page-swipe.ts). Under
// Reduce Motion the page doesn't follow the finger and comes in without sliding; a drag far enough still changes app.
import { useLayoutEffect, useMemo, type ReactNode } from "react";
import { StyleSheet, useWindowDimensions } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { EASE_PAGER } from "@/ui/motion";
import { PageSwipeContext } from "@/ui/page-swipe";

import { commits, PAGE_EDGE_GIVE, PAGE_ENTER_MS, PAGE_ENTER_SHIFT, takeEntry, type PageDir } from "./pages";

/** A drag starts moving the page past 12 pt sideways, and is left to the page's scroll past 10 pt up or down. */
const START_X = 12;
const LEAVE_Y = 10;
/** The left edge belongs to the stack's back swipe. */
const EDGE = 24;
const BACK_MS = 220;

export function PageSwipe({
  slug,
  canNext,
  canPrev,
  enabled,
  onSwipe,
  children,
}: {
  slug: string;
  /** There is an app after this one, and one before. */
  canNext: boolean;
  canPrev: boolean;
  /** Off in Settings and with one app. */
  enabled: boolean;
  /** A drag went far enough: go to the app on that side. */
  onSwipe: (dir: PageDir) => void;
  children: ReactNode;
}) {
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const x = useSharedValue(0);
  const shown = useSharedValue(1);

  // A page a swipe brought here slides in from that side.
  useLayoutEffect(() => {
    const from = takeEntry(slug);
    if (!from || reduced) return;
    x.set(from === "next" ? PAGE_ENTER_SHIFT : -PAGE_ENTER_SHIFT);
    shown.set(0);
    x.set(withTiming(0, { duration: PAGE_ENTER_MS, easing: EASE_PAGER }));
    shown.set(withTiming(1, { duration: PAGE_ENTER_MS, easing: EASE_PAGER }));
  }, [slug, reduced, x, shown]);

  const pan = useMemo(() => {
    const finish = (dx: number, speed: number) => {
      const dir: PageDir = dx < 0 ? "next" : "prev";
      const there = dir === "next" ? canNext : canPrev;
      if (there && commits(dx, width, speed)) {
        onSwipe(dir);
        return;
      }
      x.set(withTiming(0, { duration: BACK_MS, easing: EASE_PAGER }));
    };
    return Gesture.Pan()
      .enabled(enabled)
      .activeOffsetX([-START_X, START_X])
      .failOffsetY([-LEAVE_Y, LEAVE_Y])
      .hitSlop({ left: -EDGE })
      .onUpdate((e) => {
        if (reduced) return;
        const dx = e.translationX;
        const end = dx < 0 ? !canNext : !canPrev;
        x.set(end ? dx * PAGE_EDGE_GIVE : dx);
      })
      .onEnd((e, success) => {
        if (!success) {
          x.set(withTiming(0, { duration: BACK_MS, easing: EASE_PAGER }));
          return;
        }
        scheduleOnRN(finish, e.translationX, Math.abs(e.velocityX) / 1000);
      });
  }, [enabled, reduced, canNext, canPrev, width, onSwipe, x]);

  const moving = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }], opacity: shown.get() }));

  return (
    <PageSwipeContext.Provider value={enabled ? pan : null}>
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.page, moving]} collapsable={false} testID="app-page-swipe">
          {children}
        </Animated.View>
      </GestureDetector>
    </PageSwipeContext.Provider>
  );
}

const styles = StyleSheet.create({ page: { flex: 1 } });
