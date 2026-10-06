/**
 * Local date and time in a time zone. Parsers, Jev and the record builder all see "today" and "now" as local
 * wall-clock values with an explicit offset, so nothing downstream converts time zones on its own. Shared by the
 * voice agent (agent/session/clock.ts re-exports it) and the web capture pipeline.
 */
function parts(d: Date, timeZone: string): Record<string, string> {
  return Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
}

/** "+08:00" for Asia/Kuala_Lumpur at that instant (DST-safe). */
function offset(d: Date, timeZone: string): string {
  const p = parts(d, timeZone);
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  const mins = Math.round((asUtc - Math.floor(d.getTime() / 1000) * 1000) / 60_000);
  const sign = mins < 0 ? "-" : "+";
  const abs = Math.abs(mins);
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

/** YYYY-MM-DD in the time zone. */
export function localDate(timeZone: string, d = new Date()): string {
  const p = parts(d, timeZone);
  return `${p.year}-${p.month}-${p.day}`;
}

/** ISO 8601 with the zone's offset, e.g. 2026-10-05T14:03:00+08:00. */
export function localIso(timeZone: string, d = new Date()): string {
  const p = parts(d, timeZone);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${offset(d, timeZone)}`;
}

/** Adds days to a YYYY-MM-DD date (calendar arithmetic, no time zone involved). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
