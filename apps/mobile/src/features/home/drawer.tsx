// Home's dark band raised like a drawer (HomeScreen, TodayCard). A drag up anywhere on the band lifts it over the
// light sheet, following the finger, until its top meets the status bar; let go, it springs to raised or back to rest
// with the finger's velocity (SPRING_SHEET, the sheets' own spring, and a light tap when it settles at the other end,
// as a sheet's detent does). Raised, the Today list holds every entry and scrolls, loading more as its end nears;
// scrolled back to its top and pulled down, the band follows the finger down again.
//
// How the touches hand off, all on the UI thread: the band's pan and the list's own scroll (a Native gesture on the
// list's scroll view, DrawerScroller) are recognised together. While the band is moving the list is held at its top
// (scrollTo every frame), so only one of them moves. Raised, the list has the drag; the band takes it over only once
// the list is at its top and the finger goes down, from that frame's place (no jump). Rising, the band hands the rest
// of the drag to the list the moment it is all the way up. Sideways the band's pan fails early (failOffsetX), so Home's
// pager still swipes between apps at rest; raised, the pager is off.
//
// Under Reduce Motion the band still follows the finger (it is the finger's own movement) but settles with a short
// ease, never a spring.
import { createContext, forwardRef, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ScrollView, ScrollViewProps } from "react-native";
import { Gesture, GestureDetector, type NativeGesture } from "react-native-gesture-handler";
import Animated, {
  scrollTo,
  useAnimatedRef,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useScrollOffset,
  useSharedValue,
  withSpring,
  withTiming,
  type AnimatedRef,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { haptic } from "@/ui/haptics";
import { EASE_OUT, SPRING_SHEET } from "@/ui/motion";

import { drawerTarget } from "./layout";

/** The settle under Reduce Motion: a short ease to the end, no spring. */
const REDUCED_SETTLE = { duration: 200, easing: EASE_OUT };

/** The list's scroll view as the band's drawer needs it: the gesture recognised with the band's pan, and its ref. */
export type DrawerScroll = { gesture: NativeGesture; ref: AnimatedRef<Animated.ScrollView> };

const DrawerScrollContext = createContext<DrawerScroll | null>(null);
export const DrawerScrollProvider = DrawerScrollContext.Provider;

/**
 * The Today list's scroll view (FlashList's `renderScrollComponent`): a Reanimated ScrollView inside the drawer's
 * Native gesture, its ref shared with the drawer (which reads its offset and holds it at the top while the band moves)
 * and with FlashList (which pages through it). Outside a drawer it is a plain scroll view.
 */
export const DrawerScroller = forwardRef<ScrollView, ScrollViewProps>(function DrawerScroller(props, ref) {
  const drawer = useContext(DrawerScrollContext);
  const shared = drawer?.ref;
  const setRef = useCallback((node: ScrollView | null) => fillRefs(node, ref, shared), [ref, shared]);
  const view = <Animated.ScrollView {...props} ref={setRef as never} />;
  return drawer ? <GestureDetector gesture={drawer.gesture}>{view}</GestureDetector> : view;
});

/** Hands the scroll view to each ref: a callback ref is called, an object ref is filled. */
function fillRefs(node: ScrollView | null, ...refs: unknown[]) {
  for (const r of refs) {
    // The animated ref is a function on device; the test mock is a plain object.
    if (typeof r === "function") r(node);
    else if (r && typeof r === "object") (r as { current: unknown }).current = node;
  }
}

/**
 * The band's drawer: `rise` (0 resting, 1 raised) and the band's style from it, the pan to put on the band, the list's
 * scroll for DrawerScrollProvider, `raised` (the band is up or on its way: the list holds every entry) and `toggle` to
 * raise or lower it without a drag (VoiceOver's actions, a recording starting). `lift` is the band's travel in pt from
 * its place in the page; `scrolled`, how far the page around it is scrolled (pt), is taken off it, so a band the page
 * has already carried up stops at the status bar too. `enabled` is false while there is no list to raise (no table,
 * still loading, recording).
 */
export function useBandDrawer({
  enabled,
  lift,
  scrolled,
}: {
  enabled: boolean;
  lift: number;
  scrolled?: SharedValue<number>;
}) {
  const reduced = useReducedMotion();
  const rise = useSharedValue(0);
  const full = useSharedValue(lift);
  useEffect(() => {
    full.set(lift);
  }, [full, lift]);
  /** The band's travel on screen: its lift less the page's scroll. */
  const travel = useDerivedValue(() => Math.max(0, full.get() - (scrolled?.get() ?? 0)));
  /** Where the band was when the drag began, or where it was handed to the list. */
  const from = useSharedValue(0);
  /** The drag's translation at the frame the band last took it over. */
  const anchor = useSharedValue(0);
  /** The band follows the finger (false: the list has the drag). */
  const following = useSharedValue(false);
  /** `raised` has been told for this drag. */
  const told = useSharedValue(false);
  const [raised, setRaised] = useState(false);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const scrollY = useScrollOffset(scrollRef);
  const detent = useCallback(() => haptic.light(), []);

  const gestures = useMemo(() => {
    const list = Gesture.Native();
    const pan = Gesture.Pan()
      .enabled(enabled)
      .activeOffsetY([-10, 10])
      .failOffsetX([-14, 14])
      .simultaneousWithExternalGesture(list)
      .onStart((e) => {
        const at = rise.get();
        // Caught mid-settle: it stops where it is and follows from there.
        rise.set(at);
        from.set(at);
        anchor.set(e.translationY);
        following.set(at < 1);
        told.set(at > 0);
      })
      .onUpdate((e) => {
        const room = travel.get();
        if (room <= 0) return;
        if (!following.get()) {
          // Raised: the list scrolls, until it is at its top and the finger goes down.
          if (scrollY.get() > 0.5 || e.translationY <= anchor.get()) {
            anchor.set(e.translationY);
            return;
          }
          following.set(true);
          from.set(1);
        }
        const next = Math.min(1, Math.max(0, from.get() - (e.translationY - anchor.get()) / room));
        rise.set(next);
        if (next > 0 && !told.get()) {
          told.set(true);
          scheduleOnRN(setRaised, true);
        }
        if (next < 1) {
          scrollTo(scrollRef, 0, 0, false);
        } else {
          // All the way up: the rest of the drag scrolls the list.
          following.set(false);
          from.set(1);
          anchor.set(e.translationY);
        }
      })
      .onEnd((e) => {
        const at = rise.get();
        // The list had the drag, and the band never moved from raised: nothing to settle.
        if (!following.get() && at >= 1) return;
        const room = travel.get();
        const target = drawerTarget(at, e.velocityY, room);
        const velocity = room > 0 ? -e.velocityY / room : 0;
        const settled = (finished?: boolean) => {
          "worklet";
          if (finished && target === 0) scheduleOnRN(setRaised, false);
        };
        rise.set(
          reduced
            ? withTiming(target, REDUCED_SETTLE, settled)
            : withSpring(target, { ...SPRING_SHEET, velocity }, settled),
        );
        // A tap as it settles at the other end, as a sheet's detent does.
        if (target !== Math.round(from.get())) scheduleOnRN(detent);
        if (target === 1 && !told.get()) scheduleOnRN(setRaised, true);
      });
    list.simultaneousWithExternalGesture(pan);
    return { list, pan };
  }, [enabled, reduced, rise, travel, from, anchor, following, told, scrollY, scrollRef, detent]);

  /** Raises or lowers the band without a drag. */
  const toggle = useCallback(
    (open: boolean) => {
      if (open) setRaised(true);
      const done = (finished?: boolean) => {
        "worklet";
        if (finished && !open) scheduleOnRN(setRaised, false);
      };
      rise.set(reduced ? withTiming(open ? 1 : 0, REDUCED_SETTLE, done) : withSpring(open ? 1 : 0, SPRING_SHEET, done));
    },
    [rise, reduced],
  );

  /** Straight back to rest, no motion (the band is about to change under it). */
  const reset = useCallback(() => {
    rise.set(0);
    setRaised(false);
  }, [rise]);

  const bandStyle = useAnimatedStyle(() => ({ transform: [{ translateY: -rise.get() * travel.get() }] }));
  const scroll = useMemo<DrawerScroll>(() => ({ gesture: gestures.list, ref: scrollRef }), [gestures.list, scrollRef]);

  return { rise, raised, pan: gestures.pan, scroll, bandStyle, toggle, reset };
}
