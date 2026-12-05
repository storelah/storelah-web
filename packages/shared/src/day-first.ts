/**
 * Home's words for a moment (the Templates board: dayFirst, agoWord, dueWord; rounds 46b, 53 and 61):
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
import { dayMonth, dayWord } from "./money/ymd";

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const utc = (day: string) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
/** How many days `to` is after `from`. */
const daysBetween = (from: string, to: string) => Math.round((utc(to) - utc(from)) / 86_400_000);

/**
 * A day of the month and its month's short name with its ordinal: 7 and "Jan" read "7th Jan". Only the Messages sheet's
 * rows still write ordinals (`restyleWhen`); Home's own dates have none (`dayMonth`).
 */
const ordinalOf = (date: number, month: string): string => `${dayWord(date)} ${month}`;

/** A lead, a day and a time as one phrase: "Due today, 8 pm"; "Due today" with no time. */
export const leadDayTime = (lead: string, day: string, time = ""): string => `${lead} ${day}${time ? `, ${time}` : ""}`;

/**
 * `day` against `today`, the day first: "today", "tomorrow", "yesterday", "last Friday" for two to seven days back,
 * else "7 Jan"; after `lead`, with `time` after a comma when there is one.
 */
export function dayFirst(lead: string, day: string, today: string, time = ""): string {
  const days = daysBetween(today, day);
  const word =
    days === 0
      ? "today"
      : days === 1
        ? "tomorrow"
        : days === -1
          ? "yesterday"
          : days < 0 && days >= -7
            ? `last ${WEEKDAY_NAMES[new Date(utc(day)).getUTCDay()]}`
            : dayMonth(day);
  return leadDayTime(lead, word, time);
}

/** An hour of the day (0 to 23) and its minutes, as this file writes them: "8 pm", "3:30 pm", "12 am". */
const clockOf = (hour: number, minutes: string): string =>
  `${hour % 12 || 12}${minutes === "00" ? "" : `:${minutes}`} ${hour < 12 ? "am" : "pm"}`;

/**
 * A wall-clock "HH:MM" with a colon: "8 pm", "3:30 pm", "12 am". Anything else is no time, "" (round 93, as format.ts
 * clockTime): a to-do an older build saved with "06:86" reads its day alone.
 */
export function colonClock(time: string): string {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)/.exec(time);
  return m ? clockOf(Number(m[1]), m[2]) : "";
}

/**
 * Words already written for a moment elsewhere (the server's due words, `dueWhen`: "13 Nov", "3.30 pm", "Tomorrow,
 * 3.30 pm") in this file's style: a leading day of the month takes its ordinal and a time its colon ("13th Nov",
 * "3:30 pm", "Tomorrow, 3:30 pm"). Anything else as it is.
 */
export function restyleWhen(words: string): string {
  return words
    .replace(/^(\d{1,2}) ([A-Z][a-z]{2})\b/, (_, date: string, month: string) => ordinalOf(Number(date), month))
    .replace(/\b(1[0-2]|[1-9])[.:]([0-5]\d) (am|pm)\b/g, (_, h: string, minutes: string, half: string) =>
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
 * When a to-do is due against `today`: "Done" once done; nothing with no day; "Overdue" before today; else "Due today,
 * 8 pm", "Due tomorrow", "Due 20 Nov, 5 pm".
 */
export function dueWords(
  { date, time, done = false }: { date: string | null; time?: string | null; done?: boolean },
  today: string,
): string {
  if (done) return "Done";
  if (!date || !/^\d{4}-\d{2}-\d{2}/.test(date) || !/^\d{4}-\d{2}-\d{2}/.test(today)) return "";
  const day = date.slice(0, 10);
  if (day < today) return OVERDUE;
  return dayFirst("Due", day, today, time ? colonClock(time) : "");
}

/** What a to-do past its day says, alone (round 61): Recently added draws it in the late ink. */
export const OVERDUE = "Overdue";
