/**
 * Home's words for a moment, the day first and then the time (the Templates board's round 46b: dayFirst, addedWord,
 * dueWord). One helper for Home's Recently added, its full list and the Messages sheet:
 *
 *  - added: "Added today, 12:40 pm", "Added yesterday, 9:15 pm", "Added last Friday, 8:15 am", "Added 7th Jan, 8:15 am";
 *  - due: "Due today, 8 pm", "Due tomorrow, 8 pm", "Due 20th Nov, 5 pm", or the day alone with no time;
 *  - overdue: "Overdue, 13th Nov"; done: "Done".
 *
 * Times take a colon and days an ordinal here, as the founder wrote them; other times in the app keep their own style
 * (`relativeTime`, `clockTime`). Pure: days are calendar days (YYYY-MM-DD), an instant's read in the app's zone.
 */
import { dayKey, timeOfDay } from "./logs/days";
import { dayWord, monthShort } from "./money/ymd";

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const utc = (day: string) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
/** How many days `to` is after `from`. */
const daysBetween = (from: string, to: string) => Math.round((utc(to) - utc(from)) / 86_400_000);

/** A day of the month and its month's short name, as this file writes them: 7 and "Jan" read "7th Jan". */
const ordinalOf = (date: number, month: string): string => `${dayWord(date)} ${month}`;

/** "7th Jan" */
export const ordinalDay = (day: string): string => ordinalOf(Number(day.slice(8, 10)), monthShort(day));

/** A lead, a day and a time as one phrase: "Due today, 8 pm"; "Due today" with no time. */
export const leadDayTime = (lead: string, day: string, time = ""): string => `${lead} ${day}${time ? `, ${time}` : ""}`;

/**
 * `day` against `today`, the day first: "today", "tomorrow", "yesterday", "last Friday" for two to seven days back,
 * else "7th Jan"; after `lead`, with `time` after a comma when there is one.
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
            : ordinalDay(day);
  return leadDayTime(lead, word, time);
}

/** An hour of the day (0 to 23) and its minutes, as this file writes them: "8 pm", "3:30 pm", "12 am". */
const clockOf = (hour: number, minutes: string): string =>
  `${hour % 12 || 12}${minutes === "00" ? "" : `:${minutes}`} ${hour < 12 ? "am" : "pm"}`;

/** A wall-clock "HH:MM" with a colon: "8 pm", "3:30 pm", "12 am". Anything else as it is. */
export function colonClock(time: string): string {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)/.exec(time);
  return m ? clockOf(Number(m[1]), m[2]) : time;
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

/** When a row was added (an instant), against `now`: "Added today, 12:40 pm". "" for what isn't a time. */
export function addedWords(addedAt: Date | string | number, now: Date | string | number): string {
  const at = new Date(addedAt);
  const n = new Date(now);
  if (Number.isNaN(at.getTime()) || Number.isNaN(n.getTime())) return "";
  return dayFirst("Added", dayKey(at), dayKey(n), timeOfDay(at));
}

/**
 * When a to-do is due against `today`: "Done" once done; nothing with no day; "Overdue, 13th Nov" before today; else
 * "Due today, 8 pm", "Due tomorrow", "Due 20th Nov, 5 pm".
 */
export function dueWords(
  { date, time, done = false }: { date: string | null; time?: string | null; done?: boolean },
  today: string,
): string {
  if (done) return "Done";
  if (!date || !/^\d{4}-\d{2}-\d{2}/.test(date) || !/^\d{4}-\d{2}-\d{2}/.test(today)) return "";
  const day = date.slice(0, 10);
  if (day < today) return `Overdue, ${ordinalDay(day)}`;
  return dayFirst("Due", day, today, time ? colonClock(time) : "");
}
