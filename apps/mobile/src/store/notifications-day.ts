// Notifications' day picked (its Pick a day popup, features/notifications/Timeline.tsx) and the list it jumps (also the
// older capture list, LogsFeed, which hands over the days it has something on and its today). `seq` tells a pick of
// the same day again from no pick, so picking it twice jumps twice. `todaySeq` asks for Today from its top (Home).
import { create } from "zustand";

type NotificationsDay = {
  /** The days (app time zone keys) with something on them, as the list had them when the sheet opened. */
  days: readonly string[];
  /** The list's today (against the server's clock). */
  today: string;
  /** The day picked last, or null. */
  picked: string | null;
  seq: number;
  /** Goes up each time something asks for Today from its top (Home's reminders line). */
  todaySeq: number;
  /** Hands the sheet what it shows. */
  offer: (days: readonly string[], today: string) => void;
  pick: (day: string) => void;
  clear: () => void;
  /** Today, from its top, with no day picked: Home's "You have 6 new reminders today" opens Notifications this way. */
  showToday: () => void;
};

export const useNotificationsDay = create<NotificationsDay>()((set) => ({
  days: [],
  today: "",
  picked: null,
  seq: 0,
  todaySeq: 0,
  offer: (days, today) => set({ days, today }),
  pick: (day) => set((s) => ({ picked: day, seq: s.seq + 1 })),
  clear: () => set({ picked: null }),
  showToday: () => set((s) => ({ picked: null, todaySeq: s.todaySeq + 1 })),
}));
