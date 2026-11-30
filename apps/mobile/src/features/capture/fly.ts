// A filed capture card flies into its app (web CaptureDock.tsx JobCard, MOTION.md "Fly to tile"): after its rest it
// moves to the centre of the app's card or icon (store/bin-targets.ts), shrinking to 0.16 and fading out over its
// second half, and the target pulses as it lands. The two axes ease differently, so the path bends into an arc. With
// no target on screen the card lifts 200 pt and fades; under Reduce Motion it only fades, over 200 ms. Transform and
// opacity only, on the UI thread; the card is dismissed (back on the RN runtime) once the flight ends.
//
// Board v92 (round 69: "add animation of the item been dropped into the app, after speaking"): on Home's Shelf the card
// no longer flies itself. A chip with the entry's title lifts off it and is tossed on an arc into the app's poster
// (`arcOf`, `arcAt`, drawn by DropChip.tsx), while the card fades where it is (the "drop" plan); the poster takes it with
// a small bounce (`bounce`). The pure half of the toss is here.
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

/** The card as its chip lifts off it: it fades, sinking 8 and shrinking to .96, in 200 ms. */
export const DROP_FADE_MS = 200;
const DROP_FADE_EASE = Easing.bezier(0.3, 0, 1, 1);

/**
 * The toss (r69/refs-web.md 3, the board's micSetDown): the chip first lifts where it is (LIFT_MS, to LIFT_SCALE), then
 * flies for ARC_MS on a parabola whose top sits above the poster by a third of the way across (at least ARC_RISE),
 * timed linearly so the throw eases by itself. It keeps its size for the first half, then shrinks to ARC_END_SCALE as it
 * goes in, fading over the last fifth.
 */
export const LIFT_MS = 120;
export const ARC_MS = 540;
export const LIFT_SCALE = 1.04;
export const ARC_END_SCALE = 0.34;
export const ARC_RISE = 48;

/** The parabola y(t) = a t² + b t through (0, 0) and (1, dy) whose highest point (least y) is `top`. */
export type Arc = { dx: number; dy: number; a: number; b: number; top: number };

/** The arc from the chip's centre to the target's, `dx` and `dy` apart. */
export function arcOf(dx: number, dy: number): Arc {
  const top = Math.min(0, dy) - Math.max(ARC_RISE, Math.abs(dx) / 3);
  // a² + (4 top - 2 dy) a + dy² = 0; the root whose vertex falls inside the flight.
  const B = 4 * top - 2 * dy;
  const disc = Math.max(0, B * B - 4 * dy * dy);
  let a = (-B + Math.sqrt(disc)) / 2;
  const vertex = (x: number) => -(dy - x) / (2 * x);
  if (!(vertex(a) > 0 && vertex(a) < 1)) a = (-B - Math.sqrt(disc)) / 2;
  return { dx, dy, a, b: dy - a, top };
}

/** Where the chip is `t` (0..1) through the arc: its move, its size and how much of it shows. */
export function arcAt(arc: Arc, t: number): { x: number; y: number; scale: number; opacity: number } {
  "worklet";
  const u = Math.min(1, Math.max(0, t));
  return {
    x: arc.dx * u,
    y: arc.a * u * u + arc.b * u,
    scale: u <= 0.5 ? LIFT_SCALE : LIFT_SCALE - (LIFT_SCALE - ARC_END_SCALE) * ((u - 0.5) / 0.5),
    opacity: u < 0.8 ? 1 : 1 - (u - 0.8) / 0.2,
  };
}

/** The poster taking the chip: 1.04 at 40% of 420 ms with a slight overshoot (`cubic-bezier(.34, 1.56, .64, 1)`). */
export const BOUNCE_SCALE = 1.04;
export const BOUNCE_MS = 420;
const BOUNCE_EASE = Easing.bezier(0.34, 1.56, 0.64, 1);

/** Bounces a target's scale. */
export function bounce(scale: SharedValue<number>) {
  scale.set(
    withSequence(
      withTiming(BOUNCE_SCALE, { duration: BOUNCE_MS * 0.4, easing: BOUNCE_EASE }),
      withTiming(1, { duration: BOUNCE_MS * 0.6, easing: BOUNCE_EASE }),
    ),
  );
}

export type FlyPlan =
  /** Reduce Motion: opacity only. */
  | { kind: "fade" }
  /** Its chip is tossed into the poster (DropChip): the card only fades where it is. */
  | { kind: "drop" }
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
      if (plan.kind === "drop") {
        const sink = { duration: DROP_FADE_MS, easing: DROP_FADE_EASE };
        y.set(withTiming(8, sink));
        scale.set(withTiming(0.96, sink));
        opacity.set(
          withTiming(0, sink, (finished) => {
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
