// The last visit to Notifications, for the unread dots (web LogsFeed `useLastVisit`). Kept in kv as `storelah:logsVisit` so it
// survives a restart; Notifications marks it as soon as it is shown and again on blur and on going to the background, keeping
// its own copy of the previous value so entries that were new when the visit began stay new for that visit.
import { create } from "zustand";

import { kv } from "@/lib/kv";

type LogsVisit = {
  /** ISO time of the last visit; null before the first one (every entry is new, as on the web). */
  lastVisit: string | null;
  markVisited: (ts: string) => void;
};

export const useLogsVisit = create<LogsVisit>()((set) => ({
  lastVisit: kv.get("storelah:logsVisit"),
  markVisited: (ts) => {
    kv.set("storelah:logsVisit", ts);
    set({ lastVisit: ts });
  },
}));

/** Whether an entry made at `at` arrived after the last visit. */
export function isUnread(at: string, lastVisit: string | null): boolean {
  return lastVisit == null || new Date(at).getTime() > new Date(lastVisit).getTime();
}
