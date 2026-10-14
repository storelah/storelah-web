// Motion values (04-DESIGN-SYSTEM.md, "Motion gate"). Curves for anything without a finger on it, springs for
// anything a finger moved. Never ease-in, never scale(0).
import { Easing } from "react-native-reanimated";

import { MOTION } from "./tokens";

/** Entering, exiting, press feedback. */
export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
/** Moving or morphing on screen. */
export const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);
/** The iOS sheet curve. */
export const EASE_SHEET = Easing.bezier(0.32, 0.72, 0, 1);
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
