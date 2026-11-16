// Motion values (04-DESIGN-SYSTEM.md, "Motion gate"). Curves for anything without a finger on it, springs for
// anything a finger moved. Never ease-in, never scale(0).
import type { NativeStackNavigationOptions } from "expo-router";
import { Easing, FadeIn, FadeOut, ReduceMotion, useReducedMotion } from "react-native-reanimated";

import { MOTION } from "./tokens";

/** Entering, exiting, press feedback. */
export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
/** Moving or morphing on screen. */
export const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);
/** The iOS sheet curve. */
export const EASE_SHEET = Easing.bezier(0.32, 0.72, 0, 1);
/** UIKit's own ease-in-out (UIViewAnimationCurveEaseInOut): for motion kept in step with a native transition. */
export const EASE_UIKIT = Easing.bezier(0.42, 0, 0.58, 1);
/** A pager's height easing, and what moves with it (`poc.html` fitCal, homeGo). */
export const EASE_PAGER = Easing.bezier(0.2, 0.8, 0.2, 1);
/**
 * An app page fading in out of Home's sheet (app/(tabs)/apps/_layout.tsx sets it as the push's `animationDuration`):
 * the native fade reports no progress, so what moves with it is timed to the same length and curve (EASE_UIKIT).
 */
export const SHEET_FADE_MS = 350;
/** Track and ring grow (web `.track-grow`). */
export const EASE_GROW = Easing.bezier(...MOTION.grow.easing);
export const GROW_MS = MOTION.grow.durationMs;

/** Default settle, no overshoot. */
export const SPRING_SETTLE = { duration: 400, dampingRatio: 1 } as const;
/** Snap back after a drag; pass the gesture's velocity alongside. */
export const SPRING_SNAP = { duration: 400, dampingRatio: 0.8 } as const;
/** Sheets and drawers; pass the gesture's velocity alongside. */
export const SPRING_SHEET = { duration: 300, dampingRatio: 0.8 } as const;

/** Press feedback: scale and timing. */
export const PRESS_SCALE = 0.97;
export const PRESS_IN_MS = 100;
export const PRESS_OUT_MS = 150;
/** Under Reduce Motion a press dims instead of scaling. */
export const PRESS_DIM = 0.6;

/**
 * Opacity is kept under Reduce Motion (fewer and gentler, not none): a layout animation skips itself under the system
 * setting by default, so an opacity-only one opts back in. Anything that moves or scales keeps the default and is
 * skipped.
 */
export const KEEP_UNDER_REDUCE_MOTION = ReduceMotion.Never;

/** A press's feedback going in and coming back (PressableScale, the dock's mic): kept under Reduce Motion, as a dim. */
export const PRESS_IN = { duration: PRESS_IN_MS, easing: EASE_OUT, reduceMotion: KEEP_UNDER_REDUCE_MOTION };
export const PRESS_OUT = { duration: PRESS_OUT_MS, easing: EASE_OUT, reduceMotion: KEEP_UNDER_REDUCE_MOTION };

/** Content that mounts or unmounts in place (a panel, a form, a step, a chat turn): opacity only, `EASE_OUT`. */
export const FADE_IN = FadeIn.duration(200).easing(EASE_OUT).reduceMotion(KEEP_UNDER_REDUCE_MOTION);
export const FADE_OUT = FadeOut.duration(150).easing(EASE_OUT).reduceMotion(KEEP_UNDER_REDUCE_MOTION);
/** Small things that come and go under the finger (a menu, a badge, a note): quicker, so they never lag the tap. */
export const QUICK_FADE_IN = FadeIn.duration(150).easing(EASE_OUT).reduceMotion(KEEP_UNDER_REDUCE_MOTION);
export const QUICK_FADE_OUT = FadeOut.duration(120).easing(EASE_OUT).reduceMotion(KEEP_UNDER_REDUCE_MOTION);

const REDUCED_STACK: NativeStackNavigationOptions = { animation: "fade", animationMatchesGesture: true };
const DEFAULT_STACK: NativeStackNavigationOptions = {};

/**
 * Spread into every native Stack's `screenOptions`: under Reduce Motion a push becomes a cross-fade (the swipe back
 * fades too) instead of a slide. Sheets keep their own presentation (`ui/sheet.ts`).
 */
export function useStackMotion(): NativeStackNavigationOptions {
  return useReducedMotion() ? REDUCED_STACK : DEFAULT_STACK;
}
