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

/** "7th Jan" */
export const ordinalDay = (day: string): string => `${dayWord(Number(day.slice(8, 10)))} ${monthShort(day)}`;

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

/** A wall-clock "HH:MM" with a colon: "8 pm", "3:30 pm", "12 am". Anything else as it is. */
export function colonClock(time: string): string {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)/.exec(time);
  if (!m) return time;
  const h = Number(m[1]);
  return `${h % 12 || 12}${m[2] === "00" ? "" : `:${m[2]}`} ${h < 12 ? "am" : "pm"}`;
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
