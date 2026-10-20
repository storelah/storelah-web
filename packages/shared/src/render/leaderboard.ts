/** The pure half of a leaderboard (web: LeaderboardComponent.tsx): its period hint, row labels and bar lengths. */
import { bucketLabel } from "../records/shape";
import type { SeriesPoint } from "../records/component-data";
import type { LeaderboardConfig } from "../registry/components";

/** The period, as the card's hint (default all time). */
export const LEADERBOARD_PERIOD: Record<NonNullable<LeaderboardConfig["period"]>, string> = {
  today: "Today",
  week: "This week",
  month: "This month",
  year: "This year",
  all: "All time",
};

/** A group's label: entries without a value are grouped as "(none)" by the server and read "Not set". */
export const leaderLabel = bucketLabel;

/** Each row's bar as a share of the leader's value (0 when nothing is above zero). */
export function leaderRatios(points: Pick<SeriesPoint, "value">[]): number[] {
  const top = Math.max(...points.map((p) => p.value), 0);
  return points.map((p) => (top > 0 ? p.value / top : 0));
}
