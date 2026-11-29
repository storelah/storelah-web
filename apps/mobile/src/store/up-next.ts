// Home's reminders (features/home/up-next.ts useUpNext, which Home's line counts and Notifications' Today lists): what
// Later and Done hide, and which apps "Show items from" leaves out.
//
//  - Hidden: each item's key until when. Later hides one for its time (10 minutes, 30 minutes or 1 hour from the menu
//    by a Notifications card's Later; an hour from its accessibility action); Done on an alert, which has nothing to
//    tick, hides it until the day is over. Kept in kv as
//    `storelah:upNextHidden`, so a hidden item stays hidden across a restart and comes back on time; what has run out is
//    dropped as it's read. It only hides it on this phone: no reminder is sent yet.
//  - Off: the apps switched off under "Show items from", kept in kv as `storelah:upNextOff`. Still applied, so counts
//    stay as they were, but nothing opens "Show items from" since the Messages sheet went (v88): the founder decides
//    whether it comes back on Notifications (a "…") or goes.
//
// Sign-out clears both (lib/auth/sign-out.ts), so the next account starts with nothing hidden.
import { create } from "zustand";

import { liveHidden } from "@storelah/shared/notify/up-next";

import { kv } from "@/lib/kv";

type UpNextHidden = {
  /** Each hidden item's key until when, in ms since the epoch. */
  hidden: Record<string, number>;
  /** The apps whose items Home leaves out, by slug. */
  off: Record<string, true>;
  /** Hides `key` for `minutes` from `now`. */
  hide: (key: string, minutes: number, now?: number) => void;
  /** Hides `key` until the end of the day `now` is in, on the phone's clock: Done on an alert. */
  clearToday: (key: string, now?: number) => void;
  /** Shows `key` again (Undo). */
  unhide: (key: string) => void;
  /** "Show items from": which apps are left out. */
  setOff: (off: Record<string, true>) => void;
  /** Sign-out: nothing hidden or left out, here or in kv. */
  clear: () => void;
};

function save(hidden: Record<string, number>) {
  kv.set("storelah:upNextHidden", hidden);
  return { hidden };
}

/** The end of the day `now` is in, on the phone's clock, in ms. */
export function endOfDay(now: number): number {
  const d = new Date(now);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

export const useUpNextHidden = create<UpNextHidden>()((set) => ({
  hidden: liveHidden(kv.get("storelah:upNextHidden") ?? {}, Date.now()),
  off: kv.get("storelah:upNextOff") ?? {},
  hide: (key, minutes, now = Date.now()) =>
    set((s) => save({ ...liveHidden(s.hidden, now), [key]: now + minutes * 60_000 })),
  clearToday: (key, now = Date.now()) => set((s) => save({ ...liveHidden(s.hidden, now), [key]: endOfDay(now) })),
  unhide: (key) =>
    set((s) => {
      if (!(key in s.hidden)) return s;
      const { [key]: _gone, ...rest } = s.hidden;
      return save(rest);
    }),
  setOff: (off) => {
    kv.set("storelah:upNextOff", off);
    set({ off });
  },
  clear: () => {
    kv.remove("storelah:upNextHidden");
    kv.remove("storelah:upNextOff");
    set({ hidden: {}, off: {} });
  },
}));
