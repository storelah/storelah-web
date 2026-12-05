// A floating card over the page (the Templates board's round 46b `.sheet-up.sv.sv-card`, svGrow): a row's preview. It
// grows out of the row that was tapped and settles at reading height, its centre 43 pt above the screen's middle (64
// clear above it, 150 under), 16 in from the sides, radius 20, with a soft shadow and a hairline edge. It is never
// taller than the room between those margins: what's in it scrolls inside, under its own top row. While the keyboard
// is up the room ends 16 above it instead, so the card rises and shrinks and what it holds under its scroll (a row's
// Cancel and Done) stays in reach; with the keyboard down it rests where it did. It follows the keyboard: iOS's own
// timing, ahead of the move, or 250 ms once Android's has moved; at once under Reduce Motion.
//
// Motion: 260 ms ease-out from the tapped row's rect (ui/last-press.ts) to its place, passing its size by a hair at
// 72% and settling; with no row to grow from, from a little smaller and lower. Under Reduce Motion, a 160 ms fade.
// It closes on a swipe down past 70 pt (it follows the finger, fading a little, and comes back when let go sooner),
// only from the top of what scrolls inside: that scroll view is wrapped in the card's `scroll` gesture, which the swipe
// runs alongside, so a drag down from a scrolled place scrolls back up and leaves the card where it is (TemplateGrid's
// sideways scroll coordinates with its row swipe the same way). Its ✕ and the dimmed page are its holder's
// (features/setup/Drawer.tsx DrawerShell). The swipe is `useSwipeDown`, which every drawer with a grab handle shares
// (round 93, AUDIT #1).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Dimensions,
  Keyboard,
  Platform,
  StyleSheet,
  View,
  type KeyboardEvent,
  type LayoutChangeEvent,
} from "react-native";
import { Gesture, GestureDetector, type NativeGesture, type PanGesture } from "react-native-gesture-handler";
import Animated, {
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { takePress } from "./last-press";
import { EASE_OUT, EASE_PAGER, SPRING_SHEET } from "./motion";
import { useShelfInk } from "./tokens";

/** The card's place, shape and motion. */
export const FLOAT_CARD = {
  side: 16,
  top: 64,
  bottom: 150,
  /** `.sheet-up.sv.sv-card` since round 54 ("Make this more square": cards 20), as board v110 draws it. */
  radius: 20,
  foot: 20,
  growMs: 260,
  fadeMs: 160,
  /** Where in the grow it passes its size (`poc.html`: offset .72, scale 1.01). */
  over: 0.72,
  overScale: 1.01,
  /** A swipe down past this closes it. */
  close: 70,
  /** Clear above the keyboard while it's up, as at its sides. */
  overKeyboard: 16,
  /** How long it follows a keyboard that didn't say (Android's, once moved). */
  keyboardMs: 250,
  /** The least a row's height is taken for, as a share of the card's (`poc.html`: .08). */
  minScaleY: 0.08,
};

/**
 * A drawer's swipe down (round 93, AUDIT #1, the board's `.sheet-up` drag): past this share of its height, or on a flick
 * down faster than `flick` pt/s, it slides the rest of the way in `outMs` and closes; short of that it springs back.
 */
export const DRAWER_SWIPE = {
  share: 0.3,
  flick: 800,
  outMs: 180,
  /** Where a drawer's swipe may start: its top this far, the grabber and the title's row (round 93). */
  reach: 72,
  /** A drawer still up this long after its swipe closed it (its close only stepped back) comes back into view. */
  backMs: 300,
};

/**
 * The swipe down that closes a sheet: the card's (round 46b) and, since round 93, every drawer's with a grab handle. It
 * follows the finger down. The card's closes past `FLOAT_CARD.close` at once, else comes back over 180 ms; a drawer's
 * (`height`, its laid-out height) closes past `DRAWER_SWIPE.share` of it or on a flick, sliding out first (at once
 * under Reduce Motion), else springs back. With `inside`, what scrolls inside runs alongside and the swipe moves the
 * sheet only when that began at its top; with `from`, it starts only in the sheet's top. Off (`enabled` false) while
 * the sheet is held.
 */
export function useSwipeDown({
  testID,
  enabled,
  onClose,
  height,
  from,
  inside,
}: {
  testID: string;
  enabled: boolean;
  onClose: () => void;
  height?: SharedValue<number>;
  /** It starts only in the sheet's top this far (a drawer's head). */
  from?: number;
  inside?: { scroll: NativeGesture; scrollY: SharedValue<number> };
}): { pan: PanGesture; drag: SharedValue<number> } {
  const reduced = useReducedMotion();
  const drag = useSharedValue(0);
  // Whether the swipe began with what's inside scrolled to its top: only then does it move the sheet.
  const fromTop = useSharedValue(false);
  // Apart, so the worklets capture the shared value alone: `inside` also holds the scroll's NativeGesture, which can't be
  // copied to the UI thread, and a worklet reading `inside.scrollY` takes all of `inside` (round 93: every preview card
  // failed to render, "Cannot copy value of type NativeGesture").
  const scrollY = inside?.scrollY;
  const scroll = inside?.scroll;
  // A drawer swiped away: closed. One whose close only steps back (its ✕ is "Back") is still up, so it comes back into
  // view once the step is drawn; one that closed is gone by then.
  const shut = useCallback(() => {
    onClose();
    setTimeout(() => drag.set(withSpring(0, SPRING_SHEET)), DRAWER_SWIPE.backMs);
  }, [onClose, drag]);
  const pan = useMemo(() => {
    const g = Gesture.Pan()
      .withTestId(`${testID}-swipe`)
      .enabled(enabled)
      .activeOffsetY(8)
      .failOffsetY(-8)
      .failOffsetX([-16, 16])
      .onBegin(() => {
        fromTop.set(!scrollY || scrollY.get() <= 0);
      })
      .onUpdate((e) => {
        if (fromTop.get()) drag.set(Math.max(0, e.translationY));
      })
      .onEnd((e) => {
        const pulled = drag.get();
        if (!height) {
          if (pulled > FLOAT_CARD.close) scheduleOnRN(onClose);
          else drag.set(withTiming(0, { duration: 180, easing: EASE_OUT }));
          return;
        }
        const tall = height.get();
        const flicked = pulled > 0 && e.velocityY > DRAWER_SWIPE.flick;
        if (pulled <= tall * DRAWER_SWIPE.share && !flicked) {
          drag.set(withSpring(0, SPRING_SHEET));
          return;
        }
        if (reduced) {
          scheduleOnRN(shut);
          return;
        }
        drag.set(
          withTiming(tall, { duration: DRAWER_SWIPE.outMs, easing: EASE_OUT }, (done) => {
            if (done) scheduleOnRN(shut);
          }),
        );
      });
    if (from) g.hitSlop({ top: 0, height: from });
    return scroll ? g.simultaneousWithExternalGesture(scroll) : g;
  }, [testID, enabled, scrollY, scroll, height, from, reduced, fromTop, drag, onClose, shut]);
  return { pan, drag };
}

/** Where the card starts: moved and scaled to the tapped row, or a little smaller and lower with none. */
export type GrowFrom = { dx: number; dy: number; sx: number; sy: number; opacity: number };

/** The card's first frame, for a card at `card` and a press at `press` (both in the window). */
export function growFrom(
  card: { x: number; y: number; width: number; height: number },
  press: { x: number; y: number; width: number; height: number } | null,
): GrowFrom {
  if (!press || card.width <= 0 || card.height <= 0) {
    return { dx: card.width * 0.04, dy: card.height * 0.06, sx: 0.92, sy: 0.92, opacity: 0 };
  }
  return {
    dx: press.x - card.x,
    dy: press.y - card.y,
    sx: press.width / card.width,
    sy: Math.max(FLOAT_CARD.minScaleY, press.height / card.height),
    opacity: 0.55,
  };
}

/**
 * How far the keyboard reaches up the screen (0 while it's down) and how long it takes to get there, from the events
 * KeyboardAvoidingView reads: iOS's frame change ahead of the move, Android's once it has moved. The card's frame fills
 * the screen in its Modal, so this is room it gives up under the card.
 */
function useKeyboardRise(): { height: number; ms: number } {
  const [rise, setRise] = useState({ height: 0, ms: 0 });
  useEffect(() => {
    const to = (height: number, e: KeyboardEvent) => setRise({ height, ms: e.duration || FLOAT_CARD.keyboardMs });
    const subs =
      Platform.OS === "ios"
        ? [
            Keyboard.addListener("keyboardWillChangeFrame", (e) =>
              to(Math.max(0, Dimensions.get("window").height - e.endCoordinates.screenY), e),
            ),
          ]
        : [
            Keyboard.addListener("keyboardDidShow", (e) => to(e.endCoordinates.height, e)),
            Keyboard.addListener("keyboardDidHide", (e) => to(0, e)),
          ];
    return () => subs.forEach((sub) => sub.remove());
  }, []);
  return rise;
}

type FloatCardValue = {
  /** How far what scrolls inside the card is scrolled: a swipe down closes it only from the top. */
  scrollY: SharedValue<number>;
  /**
   * The gesture to wrap what scrolls inside the card in (a GestureDetector round its ScrollView): the swipe down runs
   * with it, so the scroll view keeps its own drags and the swipe moves the card only from the top.
   */
  scroll: NativeGesture;
};
const FloatCardContext = createContext<FloatCardValue | null>(null);

/** Inside a floating card, its value; null in a drawer. What's drawn in it drops its grab handle and reports its scroll. */
export function useFloatCard(): FloatCardValue | null {
  return useContext(FloatCardContext);
}

export function FloatCard({
  onClose,
  swipes = true,
  children,
  testID,
}: {
  onClose: () => void;
  /** Off while its row is edited in place (round 47): a swipe down doesn't close it. */
  swipes?: boolean;
  children: ReactNode;
  testID: string;
}) {
  const reduced = useReducedMotion();
  const ink = useShelfInk();
  const progress = useSharedValue(0);
  const from = useSharedValue<GrowFrom | null>(null);
  const size = useSharedValue({ width: 0, height: 0 });
  const scrollY = useSharedValue(0);
  const started = useRef(false);
  // The card's first layout is where it rests: it grows to there from the row just pressed.
  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const { x, y, width, height } = e.nativeEvent.layout;
      size.set({ width, height });
      if (started.current) return;
      started.current = true;
      from.set(growFrom({ x, y, width, height }, reduced ? null : takePress()));
      progress.set(
        withTiming(
          1,
          reduced
            ? { duration: FLOAT_CARD.fadeMs, easing: EASE_OUT }
            : { duration: FLOAT_CARD.growMs, easing: EASE_PAGER },
        ),
      );
    },
    [reduced, from, progress, size],
  );
  // What scrolls inside: its own native drag, recognised together with the swipe rather than one taking the other's.
  const scroll = useMemo(() => Gesture.Native().withTestId(`${testID}-scroll`), [testID]);
  const value = useMemo(() => ({ scrollY, scroll }), [scrollY, scroll]);
  const { pan, drag } = useSwipeDown({ testID, enabled: swipes, onClose, inside: value });
  const style = useAnimatedStyle(() => {
    const f = from.get();
    // Not laid out yet: in place, unseen.
    if (!f) return { opacity: 0 };
    const t = progress.get();
    const pulled = drag.get();
    const fade = Math.max(0.4, 1 - pulled / 400);
    if (reduced) return { opacity: t * fade, transform: [{ translateY: pulled }] };
    const at = [0, FLOAT_CARD.over, 1];
    const { width, height } = size.get();
    return {
      opacity: interpolate(t, at, [f.opacity, 1, 1]) * fade,
      transform: [
        { translateX: interpolate(t, at, [f.dx, -0.005 * width, 0]) },
        { translateY: interpolate(t, at, [f.dy, -0.004 * height, 0]) + pulled },
        { scaleX: interpolate(t, at, [f.sx, FLOAT_CARD.overScale, 1]) },
        { scaleY: interpolate(t, at, [f.sy, FLOAT_CARD.overScale, 1]) },
      ],
    };
  }, [reduced]);
  // The room under the card: its 150, or the keyboard's height and 16 while that's more.
  const rise = useKeyboardRise();
  const under = Math.max(FLOAT_CARD.bottom, rise.height ? rise.height + FLOAT_CARD.overKeyboard : 0);
  const room = useAnimatedStyle(
    () => ({
      paddingBottom: reduced ? under : withTiming(under, { duration: rise.ms, easing: EASE_OUT }),
    }),
    [under, rise.ms, reduced],
  );
  return (
    <Animated.View style={[styles.frame, room]} pointerEvents="box-none" testID={`${testID}-frame`}>
      <GestureDetector gesture={pan}>
        <Animated.View
          onLayout={onLayout}
          style={[
            styles.card,
            {
              backgroundColor: ink.page,
              boxShadow: `${FLOAT_LIFT}, 0 0 0 1px ${ink.line}`,
            },
            style,
          ]}
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
          testID={testID}
        >
          <View style={styles.clip}>
            <FloatCardContext.Provider value={value}>{children}</FloatCardContext.Provider>
          </View>
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

/**
 * The card's lift (board v103 `.sheet-up.sv.sv-card`): the same black shadow in both schemes, the hairline ring after it
 * in the scheme's line (useShelfInk) so the card's edge shows on the dark page too.
 */
const FLOAT_LIFT = "0 24px 60px rgba(0, 0, 0, 0.28), 0 2px 8px rgba(0, 0, 0, 0.12)";

const styles = StyleSheet.create({
  // The room the card is centred in: 64 clear above it and 150 under (useKeyboardRise's room while the keyboard is up),
  // so its centre sits 43 above the screen's middle. Its insets place it over the whole screen: the holder's
  // KeyboardAvoidingView padding doesn't reach it.
  frame: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    justifyContent: "center",
    paddingTop: FLOAT_CARD.top,
    paddingHorizontal: FLOAT_CARD.side,
  },
  // It grows from its top-left corner, as the row's rect is measured.
  card: {
    flexShrink: 1,
    maxHeight: "100%",
    borderRadius: FLOAT_CARD.radius,
    borderCurve: "continuous",
    transformOrigin: "left top",
  },
  // What's in it is cut to the card's corners; 20 under it.
  clip: {
    flexShrink: 1,
    minHeight: 0,
    paddingBottom: FLOAT_CARD.foot,
    borderRadius: FLOAT_CARD.radius,
    borderCurve: "continuous",
    overflow: "hidden",
  },
});
