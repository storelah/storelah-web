// Haptics (04-DESIGN-SYSTEM.md, "Haptics"): one per user action, in the same frame as the visual, never the only
// feedback. `setHapticsMuted(true)` silences all of them while something needs the phone still (nothing does since the
// Voice screen went).
import * as Haptics from "expo-haptics";
import { useEffect, useRef } from "react";

let muted = false;

export function setHapticsMuted(value: boolean) {
  muted = value;
}

export function hapticsMuted() {
  return muted;
}

// Haptics are best effort: a device without a Taptic Engine rejects, and that is not an error worth surfacing.
const fire = (call: () => Promise<void>) => {
  if (!muted) call().catch(() => {});
};

export const haptic = {
  /** A value ticks past a step: pickers, detents. */
  selection: () => fire(Haptics.selectionAsync),
  /** Record start/stop, lift, a sheet detent. */
  light: () => fire(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  /** A heavy landing: the trash drop. */
  medium: () => fire(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)),
  success: () => fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  error: () => fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
  /** It ended waiting on the person (not saved yet, not failed): a capture that needs a choice or a detail. */
  warning: () => fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
} as const;

export type HapticKind = keyof typeof haptic;

/**
 * An outcome felt as it lands: `success` or `error` fires once when `outcome` turns from `null` (under way) to a result
 * while mounted. A result already there on mount is silent (a reopened conversation, a list scrolled back into view),
 * unless `arriving`: it mounted with the result because the result is what just came in (a streamed part that first
 * draws already finished).
 */
export function useOutcomeHaptic(outcome: "success" | "error" | null, arriving = false) {
  const before = useRef(arriving ? null : outcome);
  useEffect(() => {
    if (before.current === null && outcome !== null) haptic[outcome]();
    before.current = outcome;
  }, [outcome]);
}
