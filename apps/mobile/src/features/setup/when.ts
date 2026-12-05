// What a form's When says and the compact calendar it opens draws (R44 §5, Apple Reminders' Date and Time): "No date",
// "Tue, 24 Nov" or "Tue, 24 Nov, 8:00 pm", and a month as weeks from Monday. Pure, so it is tested alone.
import { clockTime, WEEKDAYS } from "@storelah/shared/format";
import { addDays, monthShort, yearOf, type Ymd } from "@storelah/shared/money/ymd";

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
  const at = time && clockTime(time) ? whenTime(time) : "";
  if (!date && !at) return "No date";
  const day = whenDay(date ?? today, today);
  return at ? `${day}, ${at}` : day;
}

/** The first of `date`'s month. */
export const monthOf = (date: Ymd): Ymd => `${date.slice(0, 8)}01`;

/** The first of the month `by` months on from `month`'s (back when negative). */
export function shiftMonth(month: Ymd, by: number): Ymd {
  const [y, m] = month.split("-").map(Number);
  const at = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

/** The weeks of `month`'s month, Monday first: each a row of seven days, null outside the month. */
export function monthWeeks(month: Ymd): (Ymd | null)[][] {
  const first = monthOf(month);
  const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const days: (Ymd | null)[] = Array.from({ length: lead }, () => null);
  for (let d = first; d.slice(0, 7) === first.slice(0, 7); d = addDays(d, 1)) days.push(d);
  while (days.length % 7) days.push(null);
  return Array.from({ length: days.length / 7 }, (_, i) => days.slice(i * 7, i * 7 + 7));
}
