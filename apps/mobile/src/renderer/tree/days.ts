// A pay month's days as the blocks read them (`$page.days`). Amounts are ringgit.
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
};

export type Day = {
  date: string;
  spent: number;
  when: "past" | "today" | "later";
  limit: number | null;
  items?: DayItem[];
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Sun 8 Nov". */
export const weekdayDate = (date: string): string =>
  `${WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]} ${dayMonth(date)}`;

/** "8 Nov 2026". */
export const fullDate = (date: string): string => `${dayMonth(date)} ${yearOf(date)}`;
