/** The pure half of a streak (web: StreakComponent.tsx): its wording, the rule of a minimum-per-day streak and its chip. */
import type { FieldLike } from "../domain/dto";
import { formatValue, MONTHS } from "../format";
import type { Streak } from "../records/component-data";
import type { StreakConfig } from "../registry/components";
import { repeatsTitle } from "./titles";

/** "5 Oct", from the date's own numbers (never Intl text, which differs between server, browser and phone). */
export const streakDayName = (day: string) => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;

/** "day" or "days" after a count. */
export const streakDays = (n: number) => (n === 1 ? "day" : "days");

/**
 * The words after the figure, from the config's `label` (what a counted day is called): a label that names the day
 * takes the count on that word ("day at 2 L" -> "days at 2 L", "workout day" -> "workout days", "day" -> "days"); any
 * other label describes the days ("workout" -> "workout days"); no label is just "days". A label that, less its "day",
 * only repeats the card's title ("active day" under "Active days", "workouts" under "Workout streak") is left out, so
 * the card says "days".
 */
export function streakUnit(n: number, label?: string, title?: string): string {
  const days = streakDays(n);
  const said = label?.trim();
  if (!said) return days;
  const day = /\bdays?\b/i;
  // The label less its "day" word repeats the title ("workout day" under "Workout streak"): the card just says "days".
  if (title !== undefined && repeatsTitle(said.replace(/\bdays?\b/gi, " "), title)) return days;
  return day.test(said) ? said.replace(day, days) : `${said} ${days}`;
}

/** The rule of a minimum-per-day streak ("2,000 ml or more a day"), or null for an entry-a-day streak. */
export function streakRule(
  config: Pick<StreakConfig, "field" | "min">,
  field?: Pick<FieldLike, "type" | "options">,
): string | null {
  if (!config.field || config.min == null) return null;
  return `${formatValue(config.min, field) || config.min} or more a day`;
}

/** The line under the figure: the best run, or a nudge when there has never been one. */
export const streakBest = (streak: Pick<Streak, "best">) =>
  streak.best > 0 ? `Best ${streak.best} ${streakDays(streak.best)}` : "No streak yet: start today";

/**
 * The chip beside the figure: "Done today" once today counted; "Log today" while the streak is alive but today is
 * still empty (it still counts until the day ends); nothing for a broken streak.
 */
export function streakChip(
  streak: Pick<Streak, "current" | "lastDay">,
  today: string,
): { tone: "ok" | "warn"; text: string } | null {
  if (streak.lastDay === today) return { tone: "ok", text: "Done today" };
  if (streak.current > 0) return { tone: "warn", text: "Log today" };
  return null;
}
