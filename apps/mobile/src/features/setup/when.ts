// What a form's When says (R44 §5, Apple Reminders' Date and Time): "No date", "Tue, 24 Nov" or "Tue, 24 Nov, 8:00 pm".
// Its month is the date popup's (ui/DatePopup.tsx, round 93). Pure, so it is tested alone.
import { WEEKDAYS } from "@storelah/shared/format";
import { monthShort, yearOf, type Ymd } from "@storelah/shared/money/ymd";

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

/** The When row's value: "No date", "Tue, 24 Nov" or "Tue, 24 Nov, 8:00 pm". A time with no day is today's. */
export function whenWords(date: Ymd | null, time: string | null, today: Ymd): string {
  if (!date && !time) return "No date";
  const day = whenDay(date ?? today, today);
  return time ? `${day}, ${whenTime(time)}` : day;
}
