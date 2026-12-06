// Two things are shown once per account (round 93, the founder's decisions of 6 Dec), existing accounts included: the
// first-open tour (`tour`) and the "Set up Expenses" popup (`expensesOffer`, ./ExpensesOffer.tsx). Each is kept as
// consent is (lib/consent.ts): on the device at once, by user id (works offline, never shows it twice here), and on the
// account (POST /api/me/tour or /api/me/expenses-offer, auth_users.tour_seen_at or expenses_offered_at), so another
// device or a reinstall doesn't show it again; GET /api/me reports tourSeenAt and expensesOfferedAt. These flags are the
// only things the tour sends.
import { useSyncExternalStore } from "react";

import type { MeResponse, ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { apiPost } from "@/lib/api/client";
import { kv } from "@/lib/kv";

/** Each moment: its note on the device, its time on the account (GET /api/me) and where it is sent. */
const ONCE = {
  tour: { kv: "storelah:tourSeen", field: "tourSeenAt", path: routes.meTour },
  expensesOffer: { kv: "storelah:expensesOffered", field: "expensesOfferedAt", path: routes.meExpensesOffer },
} as const;
export type Once = keyof typeof ONCE;

type MeSeen = Pick<MeResponse, "user" | "tourSeenAt" | "expensesOfferedAt" | "readOnly">;

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** ISO time `userId` saw `what` on this device, or null. */
export function seenHere(what: Once, userId: string | undefined): string | null {
  return userId ? (kv.get(ONCE[what].kv)?.[userId] ?? null) : null;
}

/** Notes on this device that `userId` has seen `what` (the first time is kept). */
export function markSeen(what: Once, userId: string, now: Date = new Date()): void {
  const key = ONCE[what].kv;
  const seen = kv.get(key) ?? {};
  if (seen[userId]) return;
  kv.set(key, { ...seen, [userId]: now.toISOString() });
  for (const l of listeners) l();
}

/** Whether the signed-in account is still to see `what`: neither the account nor this device says it has. */
export function seenDue(what: Once, me: MeSeen | undefined): boolean {
  return !!me && !me.readOnly && !me[ONCE[what].field] && !seenHere(what, me.user.id);
}

/** seenDue, re-rendering when this device notes it seen. */
export function useSeenDue(what: Once, me: MeSeen | undefined): boolean {
  return useSyncExternalStore(subscribe, () => seenDue(what, me));
}

/** Seen here but not yet on the account (just now, or offline): SessionProvider-style, sent until it lands. */
export const seenUnsent = (what: Once, me: (MeSeen & Pick<MeResponse, "admitted">) | undefined): boolean =>
  !!me && me.admitted && !me.readOnly && !me[ONCE[what].field] && !!seenHere(what, me.user.id);

// One request at a time per moment and user.
const sending = new Map<string, Promise<boolean>>();

/** Records it on the account. True once stored (the server keeps the first time), false when it failed (sent again later). */
export function sendSeen(what: Once, userId: string): Promise<boolean> {
  const key = `${what}:${userId}`;
  const pending = sending.get(key);
  if (pending) return pending;
  const request = apiPost<ResponseOf<"meTour" | "meExpensesOffer">>(ONCE[what].path(), {})
    .then(() => true)
    .catch(() => false)
    .finally(() => sending.delete(key));
  sending.set(key, request);
  return request;
}
