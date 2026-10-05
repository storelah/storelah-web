/**
 * Day grouping for the Logs page, in the app's time zone (APP_TZ) so the server and every browser agree on which
 * day an entry belongs to. Labels are assembled by hand from numeric parts for the same reason as formatDateTime.
 */
import { APP_TZ } from "@/lib/format";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: APP_TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const hm = new Intl.DateTimeFormat("en-US", { timeZone: APP_TZ, hourCycle: "h23", hour: "numeric", minute: "numeric" });

/** "2026-10-04": the calendar day in the app time zone. */
export const dayKey = (at: Date | string) => ymd.format(new Date(at));

/** "4:41 pm" in the app time zone. */
export function timeOfDay(at: Date | string): string {
  const p = Object.fromEntries(hm.formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  const hour = Number(p.hour) % 24;
  return `${hour % 12 || 12}:${(p.minute ?? "0").padStart(2, "0")} ${hour < 12 ? "am" : "pm"}`;
}

/** "Today", "Yesterday", "Fri, 2 Oct", or "Fri, 2 Oct 2025" for another year. `now` is passed in so a render stays pure. */
export function dayLabel(key: string, now: Date): string {
  const today = dayKey(now);
  if (key === today) return "Today";
  if (key === dayKey(new Date(now.getTime() - 86_400_000))) return "Yesterday";
  const [y, m, d] = key.split("-").map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${weekday}, ${d} ${MONTHS[m - 1]}${String(y) === today.slice(0, 4) ? "" : ` ${y}`}`;
}

/** Consecutive items of the same day, in the order given (newest first). */
export function groupByDay<T>(items: T[], at: (item: T) => Date | string): { key: string; items: T[] }[] {
  const groups: { key: string; items: T[] }[] = [];
  for (const item of items) {
    const key = dayKey(at(item));
    const last = groups[groups.length - 1];
    if (last?.key === key) last.items.push(item);
    else groups.push({ key, items: [item] });
  }
  return groups;
}
