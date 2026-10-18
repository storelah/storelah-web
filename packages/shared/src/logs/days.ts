/**
 * Day grouping for the Notifications page, in the app's time zone (APP_TZ) so the server, every browser and the Expo app agree
 * on which day an entry belongs to. Labels are assembled by hand from numeric parts for the same reason as
 * formatDateTime; the parts come from format's makeFormat, whose formatter is built once (and falls back to the fixed
 * offset where an engine lacks `formatToParts`).
 */
import { MONTHS, WEEKDAYS, makeFormat } from "../format";

const { dateParts } = makeFormat();
const pad2 = (n: number) => String(n).padStart(2, "0");

/** "2026-10-04": the calendar day in the app time zone. */
export function dayKey(at: Date | string): string {
  const p = dateParts(new Date(at));
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** "4:41 pm" in the app time zone. */
export function timeOfDay(at: Date | string): string {
  const { hour, minute } = dateParts(new Date(at));
  return `${hour % 12 || 12}:${pad2(minute)} ${hour < 12 ? "am" : "pm"}`;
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
