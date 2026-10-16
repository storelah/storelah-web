// A filed capture card flies into its app (web CaptureDock.tsx JobCard, MOTION.md "Fly to tile"): after its rest it
// moves to the centre of the app's card or icon (store/bin-targets.ts), shrinking to 0.16 and fading out over its
// second half, and the target pulses as it lands. The two axes ease differently, so the path bends into an arc. With
// no target on screen the card lifts 200 pt and fades; under Reduce Motion it only fades, over 200 ms. Transform and
// opacity only, on the UI thread; the card is dismissed (back on the RN runtime) once the flight ends.
import { useCallback } from "react";
import {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { EASE_OUT, KEEP_UNDER_REDUCE_MOTION } from "@/ui/motion";
import type { WindowRect } from "@/ui/Menu";

/** The flight (web FLY_S 0.45 s). */
export const FLY_MS = 450;
/** How small the card gets as it lands. */
export const FLY_SCALE = 0.16;
/** With no target on screen the card lifts this far (pt) as it fades. */
export const FLY_LIFT = -200;
/** The target's centre is kept this far inside the window, so a card never flies off screen. */
export const FLY_EDGE = 24;
/** Reduce Motion: the card only fades, this long. */
export const FLY_FADE_MS = 200;
/** The target's pulse as the card lands: 1 → 1.035 → 1 over 420 ms. */
export const PULSE_SCALE = 1.035;
export const PULSE_MS = 420;

/** Across: an even in-out. Down: fast then settling. The mismatch is what bends the path. */
const FLY_X = Easing.bezier(0.45, 0, 0.55, 1);
const FLY_Y = Easing.bezier(0.3, 0, 0.15, 1);
/** The shrink and the fade accelerate into the target, so the card is absorbed rather than parked. */
const FLY_SHRINK = Easing.bezier(0.5, 0, 0.8, 0.6);

export type FlyPlan =
  /** Reduce Motion: opacity only. */
  | { kind: "fade" }
  /** Moves by (dx, dy); `lands`: into a target, which pulses (else it lifts away). */
  | { kind: "fly"; dx: number; dy: number; lands: boolean };

/** Where the card goes: into the target's centre (kept inside the window), else up and away. */
export function planFly({
  reduced,
  from,
  to,
  window,
}: {
  reduced: boolean;
  /** The card's box in window coordinates (null if it was never measured). */
  from: WindowRect | null;
  /** The app's view on screen, null when there is none. */
  to: WindowRect | null;
  window: { width: number; height: number };
}): FlyPlan {
  if (reduced) return { kind: "fade" };
  if (!from || !to) return { kind: "fly", dx: 0, dy: FLY_LIFT, lands: false };
  const clamp = (v: number, max: number) => Math.min(Math.max(v, FLY_EDGE), max - FLY_EDGE);
  return {
    kind: "fly",
    dx: clamp(to.x + to.width / 2, window.width) - (from.x + from.width / 2),
    dy: clamp(to.y + to.height / 2, window.height) - (from.y + from.height / 2),
    lands: true,
  };
}

const FADE = { duration: FLY_FADE_MS, easing: EASE_OUT, reduceMotion: KEEP_UNDER_REDUCE_MOTION };
const PULSE_HALF = { duration: PULSE_MS / 2, easing: EASE_OUT };

/** The card's side of the flight: its animated style, and `launch` to send it off. */
export function useFlight() {
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);

  const style = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }],
  }));

  /** Flies by `plan`, pulses `pulse` (the target's scale) if it lands, then calls `done` on the RN runtime. */
  const launch = useCallback(
    (plan: FlyPlan, pulse: SharedValue<number> | null, done: () => void) => {
      if (plan.kind === "fade") {
        opacity.set(
          withTiming(0, FADE, (finished) => {
            "worklet";
            if (finished) scheduleOnRN(done);
          }),
        );
        return;
      }
      const target = plan.lands ? pulse : null;
      x.set(withTiming(plan.dx, { duration: FLY_MS, easing: FLY_X }));
      y.set(withTiming(plan.dy, { duration: FLY_MS, easing: FLY_Y }));
      // Opacity holds for the first half (the web's [1, 1, 0]), then goes with the shrink.
      opacity.set(withDelay(FLY_MS / 2, withTiming(0, { duration: FLY_MS / 2, easing: FLY_SHRINK })));
      scale.set(
        withTiming(FLY_SCALE, { duration: FLY_MS, easing: FLY_SHRINK }, (finished) => {
          "worklet";
          if (!finished) return;
          target?.set(withSequence(withTiming(PULSE_SCALE, PULSE_HALF), withTiming(1, PULSE_HALF)));
          scheduleOnRN(done);
        }),
      );
    },
    [x, y, scale, opacity],
  );

  return { style, launch };
}
