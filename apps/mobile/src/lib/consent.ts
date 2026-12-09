// AI processing consent. Sign in's footnote is the agreement ("By continuing, you agree to the Privacy Policy."): pressing
// Continue with Google agrees. Nobody is signed in yet at that press, so it is kept on the device as pending
// (agreeBeforeSignIn) until GET /api/me names who signed in; SessionProvider then gives it to them (claimPendingConsent).
// An account signed in without consent anywhere (rare) is sent back to Sign in, where Continue agrees for it at once.
// Agreeing stores it on the device at once (works offline, lets the user straight in) and sendConsent() records it on
// the account (POST /api/me/consent), so GET /api/me reports aiConsentAt and another device or a reinstall does not ask
// again. SessionProvider sends it whenever this device has consent the server lacks.
// Consent is personal: the device copy is stored with the id of the user who gave it, and another account on the same
// device has to give its own. Components read it through useConsent(userId), which re-renders when it changes.
import { useSyncExternalStore } from "react";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { apiPost } from "./api/client";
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

/** Forgets this device's consent, and an agreement still waiting for its account (sign-out, account delete). */
export function withdrawConsent(): void {
  kv.remove("storelah:consent");
  kv.remove("storelah:consentPending");
  emit();
}

/** ISO time Continue with Google was pressed and not yet given to an account, or null. */
export function pendingConsentAt(): string | null {
  return kv.get("storelah:consentPending");
}

/** Sign in's Continue with Google, before the browser opens: the footnote's agreement, for whoever signs in next. */
export function agreeBeforeSignIn(now: Date = new Date()): void {
  kv.set("storelah:consentPending", now.toISOString());
  emit();
}

/** Drops the pending agreement: the sign-in it was for did not happen (closed, failed). */
export function clearPendingConsent(): void {
  if (pendingConsentAt() == null) return;
  kv.remove("storelah:consentPending");
  emit();
}

/**
 * Gives the pending agreement to `userId`, the account GET /api/me answered with after it, at the time Continue was
 * pressed (a time they already agreed at on this device is kept), and clears it. True when there was one to give.
 */
export function claimPendingConsent(userId: string): boolean {
  const at = pendingConsentAt();
  if (at == null) return false;
  const time = new Date(at);
  if (consentGivenAt(userId) == null) giveConsent(userId, Number.isNaN(time.getTime()) ? new Date() : time);
  kv.remove("storelah:consentPending");
  emit();
  return true;
}

/** True while an agreement from Sign in waits for its account. */
export function usePendingConsent(): boolean {
  return useSyncExternalStore(subscribe, () => pendingConsentAt() != null);
}

/** True once `userId` has given consent on this device. */
export function useConsent(userId: string | undefined): boolean {
  return useSyncExternalStore(subscribe, () => consentGivenAt(userId) != null);
}

// One request at a time per user: the session re-renders while it is in flight.
const sending = new Map<string, Promise<boolean>>();

/**
 * Records `userId`'s consent on the server. Resolves true once stored (the server keeps the first time, so a repeat is
 * harmless), false when it failed (offline, server down); the device copy still holds and it is sent again later.
 */
export function sendConsent(userId: string): Promise<boolean> {
  const pending = sending.get(userId);
  if (pending) return pending;
  const request = apiPost<ResponseOf<"meConsent">>(routes.meConsent(), {})
    .then(() => true)
    .catch(() => false)
    .finally(() => sending.delete(userId));
  sending.set(userId, request);
  return request;
}
