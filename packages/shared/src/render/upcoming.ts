/** The pure half of the upcoming list (web: UpcomingComponent.tsx): how far away each entry is, and its date. */
import type { UpcomingRow } from "../records/component-data";
import { MONTHS, WEEKDAYS } from "../format";

/** An upcoming entry with its optional second line (the subtitle field's raw value). */
export type UpcomingItem = UpcomingRow & { subtitle?: unknown };

const utc = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

/** Whole days from `today` to `day` (negative in the past). Both YYYY-MM-DD; calendar arithmetic only. */
function daysBetween(today: string, day: string): number {
  return Math.round((utc(day).getTime() - utc(today).getTime()) / 86_400_000);
}

/** "Fri 16 Oct", built from the date's own numbers (never Intl text, so server and browser agree). */
export function upcomingDayText(day: string): string {
  const d = utc(day);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** How far away an entry is: "3d overdue", "Today", "Tomorrow", a weekday within the week, "in 12d" after it. */
export function upcomingRelative(today: string, row: Pick<UpcomingItem, "date" | "overdue">): { label: string; tone: "bad" | "warn" | "neutral" } {
  const n = daysBetween(today, row.date);
  if (n < 0 || row.overdue) return { label: `${Math.max(1, -n)}d overdue`, tone: "bad" };
  if (n === 0) return { label: "Today", tone: "warn" };
  if (n === 1) return { label: "Tomorrow", tone: "neutral" };
  if (n < 7) return { label: WEEKDAYS[utc(row.date).getUTCDay()], tone: "neutral" };
  return { label: `in ${n}d`, tone: "neutral" };
}
