// Notifications' "Pick a day" sheet (app/pick-day.tsx) and the list it jumps (LogsFeed): the days the list has
// something on and its today, handed to the sheet as it opens, and the day picked, handed back. `seq` tells a pick
// of the same day again from no pick, so picking it twice jumps twice.
import { create } from "zustand";

type NotificationsDay = {
  /** The days (app time zone keys) with something on them, as the list had them when the sheet opened. */
  days: readonly string[];
  /** The list's today (against the server's clock). */
  today: string;
  /** The day picked last, or null. */
  picked: string | null;
  seq: number;
  /** Hands the sheet what it shows. */
  offer: (days: readonly string[], today: string) => void;
  pick: (day: string) => void;
  clear: () => void;
};

export const useNotificationsDay = create<NotificationsDay>()((set) => ({
  days: [],
  today: "",
  picked: null,
  seq: 0,
  offer: (days, today) => set({ days, today }),
  pick: (day) => set((s) => ({ picked: day, seq: s.seq + 1 })),
  clear: () => set({ picked: null }),
}));
