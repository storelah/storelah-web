/**
 * The periods an AI client may ask for over MCP (src/lib/mcp/tools.ts), resolved to whole local days in the app time
 * zone: the calendar periods the app's own components use (periodRange) plus the rolling ones a question in words
 * needs ("the last 30 days"), or an explicit range. Pure, so it is tested without a database.
 */
import { addLocalDays, APP_TZ, localToday } from "../format";
import { periodRange, type DayRange } from "./shape";

export const PERIOD_PRESETS = [
  "today",
  "yesterday",
  "this_week",
  "last_7_days",
  "this_month",
  "last_30_days",
  "last_90_days",
  "this_year",
  "all",
] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];

/** A preset, or an explicit range of local days, both ends included (YYYY-MM-DD). */
export type PeriodInput = PeriodPreset | { from: string; to: string };

/** The resolved period as a result reports it: `to` is the last day included, and the zone the days are in. */
export type ResolvedPeriod = { preset: string; from: string | null; to: string | null; time_zone: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A real calendar day as YYYY-MM-DD: "2026-02-30" parses (it rolls over to 2 March), so the day must survive a round trip. */
export const isDay = (s: string) => {
  if (!DAY.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

/**
 * The half-open DayRange of a period (null for "all"), and its description for the result. An explicit range must be
 * two real days in order; anything else is an error message that lists the accepted forms.
 */
export function resolvePeriod(
  input: PeriodInput | undefined,
  today = localToday(),
): { range: DayRange | null; resolved: ResolvedPeriod } | { error: string } {
  const p = input ?? "all";
  const rolling = (days: number): DayRange => ({ from: addLocalDays(today, 1 - days), to: addLocalDays(today, 1) });
  let range: DayRange | null;
  let preset: string;
  if (typeof p === "object") {
    const bad = [p.from, p.to].find((d) => typeof d !== "string" || (DAY.test(d) && !isDay(d)));
    if (bad !== undefined) return { error: `${JSON.stringify(bad)} is not a real day. ${PERIOD_HELP}` };
    // The day after the last one bounds the range, so the last day must have one with a four-digit year.
    if (isDay(p.to) && p.to > LAST_DAY) return { error: `Dates run to ${LAST_DAY} at the latest. ${PERIOD_HELP}` };
    if (!isDay(p.from) || !isDay(p.to) || p.from > p.to)
      return { error: `A period range needs "from" and "to" as YYYY-MM-DD with from <= to. ${PERIOD_HELP}` };
    range = { from: p.from, to: addLocalDays(p.to, 1) };
    preset = "custom";
  } else {
    preset = p;
    switch (p) {
      case "today":
        range = periodRange("today", 0, today);
        break;
      case "yesterday":
        range = periodRange("today", -1, today);
        break;
      case "this_week":
        range = periodRange("week", 0, today);
        break;
      case "this_month":
        range = periodRange("month", 0, today);
        break;
      case "this_year":
        range = periodRange("year", 0, today);
        break;
      case "last_7_days":
        range = rolling(7);
        break;
      case "last_30_days":
        range = rolling(30);
        break;
      case "last_90_days":
        range = rolling(90);
        break;
      case "all":
        range = null;
        break;
      default:
        return { error: `Unknown period "${String(p)}". ${PERIOD_HELP}` };
    }
  }
  return {
    range,
    resolved: { preset, from: range?.from ?? null, to: range ? addLocalDays(range.to, -1) : null, time_zone: APP_TZ },
  };
}

/** The latest day a period may end on: its next day still has a four-digit year. */
export const LAST_DAY = "9998-12-31";

export const PERIOD_HELP = `Use one of ${PERIOD_PRESETS.join(", ")}, or { "from": "YYYY-MM-DD", "to": "YYYY-MM-DD" } (both days included, ${APP_TZ}).`;
