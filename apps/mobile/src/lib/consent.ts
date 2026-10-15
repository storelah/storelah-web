// AI processing consent, kept on the device until the server route exists (T14b adds POST /api/me/consent).
// Consent is personal: it is stored with the id of the user who gave it, and another account on the same device has
// to give its own. Components read it through useConsent(userId), which re-renders when it is given or withdrawn.
import { useSyncExternalStore } from "react";

import { kv } from "./kv";

const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** ISO time `userId` gave consent on this device, or null (also when another user gave it). */
export function consentGivenAt(userId: string | undefined): string | null {
  const stored = kv.get("storelah:consent");
  return userId && stored?.userId === userId ? stored.at : null;
}

export function giveConsent(userId: string, now: Date = new Date()): void {
  kv.set("storelah:consent", { userId, at: now.toISOString() });
  emit();
}

export function withdrawConsent(): void {
  kv.remove("storelah:consent");
  emit();
}

/** True once `userId` has given consent on this device. */
export function useConsent(userId: string | undefined): boolean {
  return useSyncExternalStore(subscribe, () => consentGivenAt(userId) != null);
}
