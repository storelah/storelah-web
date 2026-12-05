// The first-open tour is shown once per account (round 93, the founder's decision of 6 Dec), existing accounts
// included. Seen is kept as consent is (lib/consent.ts): on the device at once, by user id (works offline, never shows
// it twice here), and on the account (POST /api/me/tour, auth_users.tour_seen_at), so another device or a reinstall
// doesn't show it again; GET /api/me reports tourSeenAt. This flag is the only thing the tour sends.
import { useSyncExternalStore } from "react";

import type { MeResponse, ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { apiPost } from "@/lib/api/client";
import { kv } from "@/lib/kv";

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** ISO time `userId` saw the tour on this device, or null. */
export function tourSeenHere(userId: string | undefined): string | null {
  return userId ? (kv.get("storelah:tourSeen")?.[userId] ?? null) : null;
}

/** Notes on this device that `userId` has seen it (the first time is kept). */
export function markTourSeen(userId: string, now: Date = new Date()): void {
  const seen = kv.get("storelah:tourSeen") ?? {};
  if (seen[userId]) return;
  kv.set("storelah:tourSeen", { ...seen, [userId]: now.toISOString() });
  for (const l of listeners) l();
}

/** Whether the signed-in account is still to see the tour: neither the account nor this device says it has. */
export function tourDue(me: Pick<MeResponse, "user" | "tourSeenAt" | "readOnly"> | undefined): boolean {
  return !!me && !me.readOnly && !me.tourSeenAt && !tourSeenHere(me.user.id);
}

/** tourDue, re-rendering when this device notes it seen. */
export function useTourDue(me: Pick<MeResponse, "user" | "tourSeenAt" | "readOnly"> | undefined): boolean {
  return useSyncExternalStore(subscribe, () => tourDue(me));
}

/** Seen here but not yet on the account (just ended, or ended offline): SessionProvider-style, sent until it lands. */
export const tourUnsent = (
  me: Pick<MeResponse, "user" | "tourSeenAt" | "readOnly" | "admitted"> | undefined,
): boolean => !!me && me.admitted && !me.readOnly && !me.tourSeenAt && !!tourSeenHere(me.user.id);

// One request at a time per user.
const sending = new Map<string, Promise<boolean>>();

/** Records it on the account. True once stored (the server keeps the first time), false when it failed (sent again later). */
export function sendTourSeen(userId: string): Promise<boolean> {
  const pending = sending.get(userId);
  if (pending) return pending;
  const request = apiPost<ResponseOf<"meTour">>(routes.meTour(), {})
    .then(() => true)
    .catch(() => false)
    .finally(() => sending.delete(userId));
  sending.set(userId, request);
  return request;
}
