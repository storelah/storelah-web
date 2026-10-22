/**
 * Local date and time in a time zone. Parsers, Jev and the record builder all see "today" and "now" as local
 * wall-clock values with an explicit offset, so nothing downstream converts time zones on its own. Shared by the
 * voice agent (agent/session/clock.ts re-exports it, as does src/lib/ingest/clock.ts), the web capture pipeline, the
 * display formatting in format.ts and the entry inputs (web FieldInput, the Expo app's held entry), so it imports
 * nothing and is safe in the browser and on Hermes.
 *
 * Each zone's Intl formatter is built once, on first use (Hermes builds them slowly), and read through
 * `formatToParts`. An engine without `formatToParts` or without the zone's data falls back to the zone's fixed offset
 * where it has one (APP_TZ, UTC); any other zone it cannot read is a RangeError, as Intl's own would be.
 */

/** The one time zone the product runs in for now. Also hard-coded in the SQL function record_ts(). */
export const APP_TZ = "Asia/Kuala_Lumpur";

/**
 * Minutes east of UTC of the zones whose offset no longer changes: APP_TZ has kept +08:00, without daylight saving,
 * since 1982. What the time is there when Intl cannot say.
 */
const FIXED_OFFSETS = new Map<string, number>([
  [APP_TZ, 8 * 60],
  ["UTC", 0],
  ["Etc/UTC", 0],
]);

/** The part of Intl a clock uses; tests pass a stub. */
export type ClockIntl = Pick<typeof Intl, "DateTimeFormat">;

/** What a clock on the wall in a zone shows at an instant, as numbers (month 1-12, hour 0-23). */
export type WallTime = { year: number; month: number; day: number; hour: number; minute: number; second: number };

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** The offset from UTC, in minutes, that reading `wall` at instant `d` implies (480 for Asia/Kuala_Lumpur). */
function offsetOf(d: Date, wall: WallTime): number {
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  return Math.round((asUtc - Math.floor(d.getTime() / 1000) * 1000) / 60_000);
}

function buildClock(intl: ClockIntl) {
  const formatters = new Map<string, Intl.DateTimeFormat | null>();

  /** The zone's formatter, built on its first use; null when this engine cannot read parts in that zone. */
  function formatterFor(timeZone: string): Intl.DateTimeFormat | null {
    let f = formatters.get(timeZone);
    if (f === undefined) {
      try {
        const made = new intl.DateTimeFormat("en-US", {
          timeZone,
          hourCycle: "h23",
          year: "numeric",
          month: "numeric",
          day: "numeric",
          hour: "numeric",
          minute: "numeric",
          second: "numeric",
        });
        f = typeof made.formatToParts === "function" && made.formatToParts(new Date(0)).length > 0 ? made : null;
      } catch {
        // No Intl here, or no data for this zone.
        f = null;
      }
      formatters.set(timeZone, f);
    }
    return f;
  }

  /** The wall-clock time in the zone at that instant. */
  function wallTime(d: Date, timeZone: string): WallTime {
    if (Number.isNaN(d.getTime())) throw new RangeError("Invalid time value");
    const f = formatterFor(timeZone);
    if (f) {
      const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
      // `% 24`: an engine that predates hourCycle writes midnight as hour 24.
      return {
        year: Number(p.year),
        month: Number(p.month),
        day: Number(p.day),
        hour: Number(p.hour) % 24,
        minute: Number(p.minute),
        second: Number(p.second),
      };
    }
    const fixed = FIXED_OFFSETS.get(timeZone);
    if (fixed === undefined) throw new RangeError(`Cannot tell the time in ${timeZone} on this engine`);
    const z = new Date(d.getTime() + fixed * 60_000);
    return {
      year: z.getUTCFullYear(),
      month: z.getUTCMonth() + 1,
      day: z.getUTCDate(),
      hour: z.getUTCHours(),
      minute: z.getUTCMinutes(),
      second: z.getUTCSeconds(),
    };
  }

  /** YYYY-MM-DD in the time zone. */
  function localDate(timeZone: string, d = new Date()): string {
    const p = wallTime(d, timeZone);
    return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`;
  }

  /** ISO 8601 with the zone's offset at that instant (DST-safe), e.g. 2026-10-05T14:03:00+08:00. */
  function localIso(timeZone: string, d = new Date()): string {
    const p = wallTime(d, timeZone);
    const mins = offsetOf(d, p);
    const abs = Math.abs(mins);
    const offset = `${mins < 0 ? "-" : "+"}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
    return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}${offset}`;
  }

  /**
   * The instant (ISO, UTC) of a wall-clock time in the zone: "2026-10-05T14:03" (a datetime-local input's value,
   * seconds optional) in Asia/Kuala_Lumpur is 2026-10-05T06:03:00.000Z. The reverse of localIso; null when it is not
   * such a time.
   */
  function zonedInstant(timeZone: string, local: string): string | null {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(local);
    if (!m) return null;
    const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
    if (Number.isNaN(wall)) return null;
    // The offset at the guess, then at the corrected instant, so a time next to a DST change lands on the right side.
    const at = (t: number) => offsetOf(new Date(t), wallTime(new Date(t), timeZone));
    const guess = wall - at(wall) * 60_000;
    return new Date(wall - at(guess) * 60_000).toISOString();
  }

  return { wallTime, localDate, localIso, zonedInstant };
}

export type Clock = ReturnType<typeof buildClock>;

let engineClock: Clock | null = null;

/**
 * A clock reading time through `intl` (tests pass a stub). Every clock over the engine's own Intl is the same one, so
 * each zone's formatter is built once however many modules read the time.
 */
export function makeClock(intl: ClockIntl = Intl): Clock {
  if (intl !== Intl) return buildClock(intl);
  if (!engineClock) engineClock = buildClock(Intl);
  return engineClock;
}

export const { wallTime, localDate, localIso, zonedInstant } = makeClock();

/** Adds days to a YYYY-MM-DD date (calendar arithmetic, no time zone involved). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The months' full names, January first: a calendar's heading, a "{month}" title, Home's date. */
export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/**
 * A stored date or datetime as its day in the app zone (YYYY-MM-DD): a date as is, an ISO time in APP_TZ; null for
 * none or anything that is not one.
 */
export function localDayOf(value: unknown): string | null {
  if (typeof value !== "string" || value === "") return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : localDate(APP_TZ, new Date(ms));
}
