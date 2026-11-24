// Notifications' three views (`board-v59` SCREENS.notifications, round 37): Today, Coming up and Past, picked with the
// pill switch under the title, and a day picked from the "Pick a day" sheet. Today is one plain list, no heading; Coming
// up runs soonest first and Past newest first, each under its days' headings ("Tomorrow", "Yesterday", "Tue 24 Nov").
// A day picked with nothing on it still gets its heading ("Nothing on this day"), so the jump lands somewhere. Days are
// the app time zone's (dayKey), against the server's clock.
import { dayKey } from "@storelah/shared/logs/days";
import { MONTHS, WEEKDAYS } from "@storelah/shared/format";

/** The pill switch's segments, in order. */
export const NOTIFICATION_TABS = [
  { value: "today", label: "Today" },
  { value: "up", label: "Coming up" },
  { value: "past", label: "Past" },
] as const;
export type NotificationTab = (typeof NOTIFICATION_TABS)[number]["value"];

/** What a view says with nothing in it. */
export const TAB_EMPTY: Record<NotificationTab, string> = {
  today: "Nothing today",
  up: "Nothing coming up",
  past: "Nothing before today",
};
/** Under a picked day's heading when nothing is on it. */
export const DAY_NONE = "Nothing on this day";

/**
 * One item of the list: a day's heading (`day`, its key), a row (`last` of its day: no hairline under it), or a picked
 * day's "Nothing on this day".
 */
export type TabItem<T> =
  | { type: "header"; key: string; day: string; label: string }
  | { type: "row"; key: string; row: T; last: boolean }
  | { type: "none"; key: string; day: string };

const DAY_MS = 86_400_000;
const shift = (key: string, days: number) =>
  new Date(Date.parse(`${key}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** The view a day falls in, against `today` (its key). */
export function tabOfDay(day: string, today: string): NotificationTab {
  return day === today ? "today" : day > today ? "up" : "past";
}

/** A day's heading: "Yesterday", "Tomorrow", else "Tue 24 Nov" (the year added when it isn't this year's). */
export function dayHeading(day: string, today: string): string {
  if (day === shift(today, -1)) return "Yesterday";
  if (day === shift(today, 1)) return "Tomorrow";
  const [y, m, d] = day.split("-").map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${weekday} ${d} ${MONTHS[m - 1]}${String(y) === today.slice(0, 4) ? "" : ` ${y}`}`;
}

/**
 * The list for `tab`: `rows` (newest first, as the feed has them) that fall in it, Today's as one list, the others under
 * their days' headings. `picked`, a day in this view with nothing on it, gets its heading and DAY_NONE.
 */
export function tabItems<T extends { id: string }>(
  rows: readonly T[],
  at: (row: T) => string,
  now: Date,
  tab: NotificationTab,
  picked?: string | null,
): TabItem<T>[] {
  const today = dayKey(now);
  const mine = rows.filter((r) => tabOfDay(dayKey(at(r)), today) === tab);
  if (tab === "today") return mine.map((row, n) => ({ type: "row", key: row.id, row, last: n === mine.length - 1 }));
  // Coming up reads soonest first: the feed's newest-first order, turned round.
  const ordered = tab === "up" ? [...mine].reverse() : mine;
  const days = new Map<string, T[]>();
  for (const row of ordered) {
    const day = dayKey(at(row));
    const list = days.get(day);
    if (list) list.push(row);
    else days.set(day, [row]);
  }
  if (picked && tabOfDay(picked, today) === tab && !days.has(picked)) days.set(picked, []);
  const keys = [...days.keys()].sort((a, b) => (tab === "up" ? a.localeCompare(b) : b.localeCompare(a)));
  return keys.flatMap((day): TabItem<T>[] => {
    const list = days.get(day) ?? [];
    const header: TabItem<T> = { type: "header", key: `day-${day}`, day, label: dayHeading(day, today) };
    if (!list.length) return [header, { type: "none", key: `none-${day}`, day }];
    return [header, ...list.map((row, n) => ({ type: "row" as const, key: row.id, row, last: n === list.length - 1 }))];
  });
}

/** Where a picked day's view begins in its list: its heading's index (Today's list has none: its top). */
export function dayIndex<T>(items: readonly TabItem<T>[], day: string): number {
  return items.findIndex((i) => i.type !== "row" && i.day === day);
}
