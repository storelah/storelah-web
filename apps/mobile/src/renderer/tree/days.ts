// A pay month's days as the blocks read them (`$page.days`). Amounts are ringgit.
import { APP_TZ, localIso } from "@storelah/shared/clock";
import { dayMonth, yearOf } from "@storelah/shared/money/ymd";

export type DayItem = {
  type: "in" | "out";
  what: string;
  amount: number;
  expected: boolean;
  id?: string;
  day?: number | "last";
  from?: string;
  until?: string | null;
  natural?: string;
  /** Who added a row in Money in and when it last changed; `salary` when the source that starts the pay month posted it. */
  about?: { by: "app" | "you"; repeats?: number | "last"; addedTo?: string; edited?: string; salary?: boolean };
  /** Money in from the source that starts the pay month (revision 8's "Total salary"). */
  salary?: boolean;
};

export type Day = {
  date: string;
  spent: number;
  when: "past" | "today" | "later";
  limit: number | null;
  items?: DayItem[];
  /** On a day still to come, what the pay month before spent on its same day (revision 10), and that date. */
  last?: number | null;
  lastDate?: string | null;
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Sun 8 Nov". */
export const weekdayDate = (date: string): string =>
  `${WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]} ${dayMonth(date)}`;

/** "8 Nov 2026". */
export const fullDate = (date: string): string => `${dayMonth(date)} ${yearOf(date)}`;

/** A stored time on the app zone's wall clock, as editedWord reads it. */
export const isoInAppZone = (iso: string): string => localIso(APP_TZ, new Date(iso)).slice(0, 16);

/** "14 Nov 2026, 1.23 pm", from the app zone's wall clock. */
export function editedWord(edited: string): string {
  const [h, m] = edited.slice(11, 16).split(":").map(Number);
  return `${fullDate(edited.slice(0, 10))}, ${h % 12 || 12}.${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}
