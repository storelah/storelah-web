/**
 * A to-do's due badge (the Expo app's upcoming card and Home's Today list): how long is left until the due moment, or
 * how long ago it passed, and the badge's tone. Pure: the caller passes "now" as the app zone's wall clock
 * (`appNow()`), so tests pin it.
 *
 * - More than a day left: "7d left", grey. 25 h left is "1d left" (days round down).
 * - Under a day: "5h left", under an hour "40m left", amber.
 * - Past the due moment: "7d ago", under a day late "3h ago" / "12m ago", red. At the due moment itself (0 minutes
 *   left) the entry counts as due: "0m ago" in red, read as "Due now".
 * - A date with no time is due all that day: "Today" in amber on it, "1d ago" in red from the next day, "2d left" in
 *   grey before it, counted in calendar days.
 * - No due date, or done: no badge.
 */
import { APP_TZ, localIso } from "../clock";

/** later: grey, soon: amber (due within the day), late: red (past due). */
export type DueTone = "later" | "soon" | "late";

export type DueBadge = {
  /** "7d left", "5h left", "Today", "3h ago". */
  label: string;
  tone: DueTone;
  /** The label in full words: "Due in 7 days", "Due today", "Overdue by 3 hours". */
  a11y: string;
};

/** The app zone's wall clock now, "YYYY-MM-DDTHH:MM" (the form `dueBadge` reads). */
export function appNow(d: Date = new Date()): string {
  return localIso(APP_TZ, d).slice(0, 16);
}

const DAY = 1440;

/** Minutes from the epoch to a wall-clock day and time, read as if UTC (calendar arithmetic, no zone involved). */
function wallMinutes(day: string, time = "00:00"): number {
  const [y, m, d] = day.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  return Math.round(Date.UTC(y, m - 1, d, hh || 0, mm || 0) / 60_000);
}

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

/** A span in minutes as its largest whole unit: [3, "d", "days"], [5, "h", "hours"], [40, "m", "minutes"]. */
function span(mins: number): [number, string, string] {
  if (mins >= DAY) return [Math.floor(mins / DAY), "d", "day"];
  if (mins >= 60) return [Math.floor(mins / 60), "h", "hour"];
  return [mins, "m", "minute"];
}

/**
 * The badge for an entry due on `due.date` (YYYY-MM-DD, app zone) at `due.time` (HH:MM, or none for a date-only due),
 * seen at `now` (`appNow()`). Null for no due date or a done entry.
 */
export function dueBadge(
  now: string,
  due: { date: string | null | undefined; time?: string | null } | null | undefined,
  opts: { done?: boolean } = {},
): DueBadge | null {
  if (opts.done || !due?.date) return null;
  const today = now.slice(0, 10);
  if (!due.time) {
    const n = Math.round((wallMinutes(due.date) - wallMinutes(today)) / DAY);
    if (n === 0) return { label: "Today", tone: "soon", a11y: "Due today" };
    if (n < 0) return { label: `${-n}d ago`, tone: "late", a11y: `Overdue by ${plural(-n, "day")}` };
    return { label: `${n}d left`, tone: "later", a11y: `Due in ${plural(n, "day")}` };
  }
  const left = wallMinutes(due.date, due.time) - wallMinutes(today, now.slice(11, 16));
  if (left <= 0) {
    if (left === 0) return { label: "0m ago", tone: "late", a11y: "Due now" };
    const [n, u, word] = span(-left);
    return { label: `${n}${u} ago`, tone: "late", a11y: `Overdue by ${plural(n, word)}` };
  }
  const [n, u, word] = span(left);
  return { label: `${n}${u} left`, tone: u === "d" ? "later" : "soon", a11y: `Due in ${plural(n, word)}` };
}
