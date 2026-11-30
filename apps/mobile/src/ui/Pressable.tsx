import { useCallback, useMemo, useState, type ReactNode } from "react";
import type {
  AccessibilityActionEvent,
  AccessibilityRole,
  AccessibilityState,
  LayoutChangeEvent,
  StyleProp,
  ViewStyle,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { haptic, type HapticKind } from "./haptics";
import { notePress } from "./last-press";
import { PRESS_DIM, PRESS_IN, PRESS_OUT, PRESS_SCALE } from "./motion";

/**
 * The smallest touch target, in pt. A smaller visual gets the difference as hit slop on both the view (so UIKit and
 * Android hit-testing deliver touches outside its bounds) and the Tap (so its own bounds check accepts them): RNGH's
 * gesture hitSlop alone never grows the touch area on iOS.
 */
export const MIN_TARGET = 44;

/** The one accessibility action every control answers: VoiceOver's and TalkBack's activate (a whole tap). */
export const ACTIVATE = [{ name: "activate" as const }];

export type PressableScaleProps = {
  onPress: () => void;
  /** Required: every pressable says what it is and what it does. */
  accessibilityRole: AccessibilityRole;
  accessibilityLabel: string;
  accessibilityHint?: string;
  accessibilityState?: AccessibilityState;
  disabled?: boolean;
  /** Fired once, in the same frame as the press commits. */
  haptic?: HapticKind;
  /**
   * `scale` for buttons and cards; `opacity` for full-width rows, where a scale reads as a wobble; `none` for a view that
   * answers the press itself (interactive glass), so the two never stack.
   */
  feedback?: "scale" | "opacity" | "none";
  /** How far a `scale` press shrinks it: PRESS_SCALE, or a big card's lighter 0.98 (a Home poster). */
  scale?: number;
  /** Its fill, at rest and pressed, eased between on the UI thread (a poster's "+" disc). */
  fill?: { rest: string; pressed: string };
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** More things VoiceOver and TalkBack offer on this element (their actions rotor), e.g. what a long press opens. */
  actions?: readonly PressAction[];
  children: ReactNode;
};

/** An accessibility action beside "activate": its name, its spoken label and what it does. */
export type PressAction = { name: string; label: string; onAction: () => void };

/**
 * The house pressable: a Gesture.Tap with press feedback on the UI thread (scale 0.97, or a dim under Reduce Motion
 * and for rows). Feedback on press-in, commit on press-out. VoiceOver/TalkBack activate it through the `activate`
 * accessibility action, so it never depends on a synthesised touch.
 */
export function PressableScale({
  onPress,
  accessibilityRole,
  accessibilityLabel,
  accessibilityHint,
  accessibilityState,
  disabled = false,
  haptic: hapticKind,
  feedback = "scale",
  scale = PRESS_SCALE,
  fill,
  style,
  testID,
  actions,
  children,
}: PressableScaleProps) {
  const reduced = useReducedMotion();
  const pressed = useSharedValue(0);
  const [slop, setSlop] = useState(0);

  // Its size, for where it is in the window as a press commits: a row's preview card grows out of it (./last-press.ts).
  const size = useSharedValue({ width: 0, height: 0 });
  const commit = useCallback(() => {
    if (hapticKind) haptic[hapticKind]();
    onPress();
  }, [onPress, hapticKind]);

  const tap = useMemo(
    () =>
      Gesture.Tap()
        .enabled(!disabled)
        .maxDuration(5000)
        .shouldCancelWhenOutside(false)
        .maxDistance(24)
        .hitSlop(slop)
        .withTestId(testID ?? accessibilityLabel)
        .onBegin(() => {
          pressed.set(withTiming(1, PRESS_IN));
        })
        .onEnd((e, success) => {
          if (!success) return;
          // Its rect in the window, from where the finger is on the screen and in it: noted before the press is heard.
          const { width, height } = size.get();
          if (width > 0) scheduleOnRN(notePress, { x: e.absoluteX - e.x, y: e.absoluteY - e.y, width, height });
          scheduleOnRN(commit);
        })
        .onFinalize(() => {
          pressed.set(withTiming(0, PRESS_OUT));
        }),
    [disabled, slop, testID, accessibilityLabel, pressed, commit, size],
  );

  const dim = reduced || feedback === "opacity";
  const none = feedback === "none";
  const animated = useAnimatedStyle(() => {
    const p = pressed.get();
    const filled = fill ? { backgroundColor: interpolateColor(p, [0, 1], [fill.rest, fill.pressed]) } : {};
    if (none) return filled;
    return dim
      ? { ...filled, opacity: 1 - (1 - PRESS_DIM) * p }
      : { ...filled, transform: [{ scale: 1 - (1 - scale) * p }] };
  });

  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const { width, height } = e.nativeEvent.layout;
      size.set({ width, height });
      const next = Math.ceil(Math.max(0, (MIN_TARGET - Math.min(width, height)) / 2));
      setSlop((prev) => (prev === next ? prev : next));
    },
    [size],
  );

  const onAccessibilityAction = useCallback(
    (e: AccessibilityActionEvent) => {
      const name = e.nativeEvent.actionName;
      if (name === "activate") {
        if (!disabled) commit();
        return;
      }
      actions?.find((a) => a.name === name)?.onAction();
    },
    [disabled, commit, actions],
  );
  const accessibilityActions = useMemo(
    () => (actions?.length ? [...ACTIVATE, ...actions.map(({ name, label }) => ({ name, label }))] : ACTIVATE),
    [actions],
  );

  return (
    <GestureDetector gesture={tap}>
      <Animated.View
        accessible
        accessibilityRole={accessibilityRole}
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ ...accessibilityState, disabled }}
        accessibilityActions={accessibilityActions}
        onAccessibilityAction={onAccessibilityAction}
        onLayout={onLayout}
        hitSlop={slop}
        testID={testID}
        style={[style, animated]}
      >
        {children}
      </Animated.View>
    </GestureDetector>
  );
}
