/**
 * Calendar days in Kuala Lumpur, where the app's people are: the day key of the usage rollup (ai_usage_daily), the
 * activity table and the reports' periods. Malaysia is UTC+8 all year (no daylight saving), so plain arithmetic is exact.
 */
const KL_OFFSET_MS = 8 * 3_600_000;

/** The KL calendar day of an instant, as YYYY-MM-DD. */
export function klDayOf(at: Date): string {
  return new Date(at.getTime() + KL_OFFSET_MS).toISOString().slice(0, 10);
}

/** A YYYY-MM-DD day moved by `days` (negative goes back). */
export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** The instant a KL day starts. */
export function klMidnight(day: string): Date {
  return new Date(`${day}T00:00:00+08:00`);
}
