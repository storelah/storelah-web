/**
 * Local date and time in a time zone. Parsers, Jev and the record builder all see "today" and "now" as local
 * wall-clock values with an explicit offset, so nothing downstream converts time zones on its own. Shared by the
 * voice agent (agent/session/clock.ts re-exports it), the web capture pipeline and the entry inputs (FieldInput), so
 * it imports nothing and is safe in the browser.
 */
function parts(d: Date, timeZone: string): Record<string, string> {
  return Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
}

/** The zone's offset from UTC at that instant, in minutes (480 for Asia/Kuala_Lumpur). */
function offsetMinutes(d: Date, timeZone: string): number {
  const p = parts(d, timeZone);
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - Math.floor(d.getTime() / 1000) * 1000) / 60_000);
}

/** "+08:00" for Asia/Kuala_Lumpur at that instant (DST-safe). */
function offset(d: Date, timeZone: string): string {
  const mins = offsetMinutes(d, timeZone);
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

/**
 * The instant (ISO, UTC) of a wall-clock time in the zone: "2026-10-05T14:03" (a datetime-local input's value, seconds
 * optional) in Asia/Kuala_Lumpur is 2026-10-05T06:03:00.000Z. The reverse of localIso; null when it is not such a time.
 */
export function zonedInstant(timeZone: string, local: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(local);
  if (!m) return null;
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
  if (Number.isNaN(wall)) return null;
  // The offset at the guess, then at the corrected instant, so a time next to a DST change lands on the right side.
  const guess = wall - offsetMinutes(new Date(wall), timeZone) * 60_000;
  return new Date(wall - offsetMinutes(new Date(guess), timeZone) * 60_000).toISOString();
}

/** Adds days to a YYYY-MM-DD date (calendar arithmetic, no time zone involved). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
