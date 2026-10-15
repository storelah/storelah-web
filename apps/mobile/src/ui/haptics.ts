// Haptics (04-DESIGN-SYSTEM.md, "Haptics"): one per user action, in the same frame as the visual, never the only
// feedback. `setHapticsMuted(true)` silences all of them, e.g. for the length of a LiveKit session.
import * as Haptics from "expo-haptics";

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
} as const;

export type HapticKind = keyof typeof haptic;
