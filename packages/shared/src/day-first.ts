/**
 * Home's words for a moment (the Templates board: agoWord, dueWord, dueOn; rounds 46b, 53, 61 and 93):
 *
 *  - ago: how long ago a row was added, "Just now", "10 minutes ago", "3 hours ago", "Yesterday", "4 days ago", then its
 *    date, "7 Nov" ("7 Nov 2025" in another year);
 *  - due: "Due today, 8 pm", "Due tomorrow", "Due 20 Nov, 5 pm", or the day alone with no time; "Overdue" alone before
 *    today; "Done" once done.
 *
 * Dates are the day and the month with no ordinal ("20 Nov"), and times take a colon ("3:30 pm"); other times in the app
 * keep their own style (`relativeTime`, `clockTime`). Pure: days are calendar days (YYYY-MM-DD), an instant's read in
 * the app's zone.
 */
import { dayKey } from "./logs/days";
import { dayMonth } from "./money/ymd";

const utc = (day: string) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
/** How many days `to` is after `from`. */
const daysBetween = (from: string, to: string) => Math.round((utc(to) - utc(from)) / 86_400_000);

/** A lead, a day and a time as one phrase: "Due today, 8 pm"; "Due today" with no time. */
export const leadDayTime = (lead: string, day: string, time = ""): string => `${lead} ${day}${time ? `, ${time}` : ""}`;

/** An hour of the day (0 to 23) and its minutes, as this file writes them: "8 pm", "3:30 pm", "12 am". */
const clockOf = (hour: number, minutes: string): string =>
  `${hour % 12 || 12}${minutes === "00" ? "" : `:${minutes}`} ${hour < 12 ? "am" : "pm"}`;

/**
 * A wall-clock "HH:MM" with a colon: "8 pm", "3:30 pm", "12 am". A clock that can't be (round 93: "06:86", saved by an
 * older build from words heard wrong) is no time at all: "". Anything else as it is.
 */
export function colonClock(time: string): string {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)/.exec(time);
  if (m) return clockOf(Number(m[1]), m[2]);
  return /^\d{1,2}:\d{2}/.test(time) ? "" : time;
}

/**
 * Words already written for a moment elsewhere (the server's due words, `dueWhen`: "13 Nov", "3.30 pm", "Tomorrow,
 * 3.30 pm") in this file's style: a time takes its colon ("3:30 pm", "Tomorrow, 3:30 pm"); a date stays as it is, with
 * no ordinal (round 93: "13 Nov"). Anything else as it is.
 */
export function restyleWhen(words: string): string {
  return words.replace(/\b(1[0-2]|[1-9])[.:]([0-5]\d) (am|pm)\b/g, (_, h: string, minutes: string, half: string) =>
    clockOf((Number(h) % 12) + (half === "pm" ? 12 : 0), minutes),
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * How long ago a row was added (an instant), against `now` (round 53): "Just now" under a minute, "N minutes ago" under
 * an hour, "N hours ago" the same day, "Yesterday" the day before, "N days ago" up to seven days back, else its date
 * ("7 Nov", with the year when it isn't this year's). Days are calendar days in the app's zone. "" for what isn't a time.
 */
export function agoWords(addedAt: Date | string | number, now: Date | string | number): string {
  const at = new Date(addedAt);
  const n = new Date(now);
  if (Number.isNaN(at.getTime()) || Number.isNaN(n.getTime())) return "";
  const minutes = Math.floor((n.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${plural(minutes, "minute")} ago`;
  const day = dayKey(at);
  const today = dayKey(n);
  const days = daysBetween(day, today);
  if (days <= 0) return `${plural(Math.floor(minutes / 60), "hour")} ago`;
  if (days === 1) return "Yesterday";
  if (days <= 7) return `${days} days ago`;
  return day.slice(0, 4) === today.slice(0, 4) ? dayMonth(day) : `${dayMonth(day)} ${day.slice(0, 4)}`;
}

/**
 * The one due wording outside Notifications (round 93, board `dueOn`): "Due today", "Due tomorrow, 3 pm", "Due 3 Dec";
 * a day past reads as its date too ("Due 13 Nov" on a done to-do), never "last Friday" and never an ordinal. Whether an
 * open one past its day says "Overdue" instead is the caller's (`dueWords`). `time` is already in words ("3 pm").
 */
export function dueOn(day: string, today: string, time = ""): string {
  const days = daysBetween(today, day);
  return leadDayTime("Due", days === 0 ? "today" : days === 1 ? "tomorrow" : dayMonth(day), time);
}

/**
 * When a to-do is due against `today`: "Done" once done; nothing with no day; "Overdue" before today; else "Due today,
 * 8 pm", "Due tomorrow", "Due 20 Nov, 5 pm" (`dueOn`).
 */
export function dueWords(
  { date, time, done = false }: { date: string | null; time?: string | null; done?: boolean },
  today: string,
): string {
  if (done) return "Done";
  if (!date || !/^\d{4}-\d{2}-\d{2}/.test(date) || !/^\d{4}-\d{2}-\d{2}/.test(today)) return "";
  const day = date.slice(0, 10);
  if (day < today) return OVERDUE;
  return dueOn(day, today, time ? colonClock(time) : "");
}

/** What a to-do past its day says, alone (round 61): Recently added draws it in the late ink. */
export const OVERDUE = "Overdue";
