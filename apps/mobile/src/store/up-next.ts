// Home's Up next: the items "Remind me" hides, each until its time (10 minutes, 30 minutes or 1 hour from the pick).
// Kept in kv as `storelah:upNextHidden`, so a hidden item stays hidden across a restart and comes back on time; what has
// run out is dropped as it's read. It only hides the card on this phone: no reminder is sent yet.
import { create } from "zustand";

import { liveHidden } from "@storelah/shared/notify/up-next";

import { kv } from "@/lib/kv";

type UpNextHidden = {
  /** Each hidden item's key until when, in ms since the epoch. */
  hidden: Record<string, number>;
  /** Hides `key` for `minutes` from `now`. */
  hide: (key: string, minutes: number, now?: number) => void;
  /** Shows `key` again (the toast's Undo). */
  unhide: (key: string) => void;
};

function save(hidden: Record<string, number>) {
  kv.set("storelah:upNextHidden", hidden);
  return { hidden };
}

export const useUpNextHidden = create<UpNextHidden>()((set) => ({
  hidden: liveHidden(kv.get("storelah:upNextHidden") ?? {}, Date.now()),
  hide: (key, minutes, now = Date.now()) =>
    set((s) => save({ ...liveHidden(s.hidden, now), [key]: now + minutes * 60_000 })),
  unhide: (key) =>
    set((s) => {
      if (!(key in s.hidden)) return s;
      const { [key]: _gone, ...rest } = s.hidden;
      return save(rest);
    }),
}));
