// What a form's When says (R44 §5, Apple Reminders' Date and Time): "No date", "Tue, 24 Nov" or "Tue, 24 Nov, 8:00 pm".
// Its month is the date popup's (ui/DatePopup.tsx, round 93). Pure, so it is tested alone.
import { clockTime, WEEKDAYS } from "@storelah/shared/format";
import { monthShort, yearOf, type Ymd } from "@storelah/shared/money/ymd";

/**
 * A stored time a clock can show, else none: "06:86", saved by older builds, reads as no time, so When offers one to
 * pick (round 93). The 00–23:00–59 test is shared `clockTime`'s.
 */
export const realTime = (time: string | null): string | null => (time && clockTime(time) ? time : null);

/** A wall-clock "HH:MM" as "8:00 pm". */
export function whenTime(time: string): string {
  const [h, m] = time.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

const weekday = (date: Ymd): string => WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];

/** A day as "Tue, 24 Nov", with its year when it isn't `today`'s. */
export function whenDay(date: Ymd, today: Ymd): string {
  const year = yearOf(date) === yearOf(today) ? "" : ` ${yearOf(date)}`;
  return `${weekday(date)}, ${Number(date.slice(8, 10))} ${monthShort(date)}${year}`;
}

/**
 * The When row's value: "No date", "Tue, 24 Nov" or "Tue, 24 Nov, 8:00 pm". A time with no day is today's; one that
 * can't be on a clock (an older build's "06:86", round 93) is none, as clockTime says.
 */
export function whenWords(date: Ymd | null, time: string | null, today: Ymd): string {
  const at = realTime(time);
  if (!date && !at) return "No date";
  const day = whenDay(date ?? today, today);
  return at ? `${day}, ${whenTime(at)}` : day;
}
