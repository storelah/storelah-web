/** The pure half of a goal (web: GoalComponent.tsx): its verdict, the pace it shows and the meter's tone. */
import type { GoalConfig } from "../registry/components";

/** The period, as the card's hint. */
export const GOAL_PERIOD: Record<GoalConfig["period"], string> = { today: "Today", week: "This week", month: "This month", year: "This year" };

export type GoalTone = "neutral" | "ok" | "warn" | "bad";

export type GoalStatus = {
  /** value / target; may exceed 1. */
  ratio: number;
  tone: GoalTone;
  /** What the chip says; null when there is nothing to say yet. */
  verdict: string | null;
  /** How much is left to reach the target (up) or to spend before the limit (down); negative once over a limit. */
  remaining: number;
};

/**
 * The verdict of a goal. `pace`: the share of the period already elapsed (0..1), or null.
 *  - up (reach the target): reached → ok; at or above pace → ok "On track"; within 75% of pace → warn "Behind";
 *    further behind → bad. Without a pace nothing is judged until the target is reached.
 *  - down (stay under a limit): over → bad; ahead of an even pace (spending fast) → warn; else ok "Within limit".
 *    Without a pace, 85% of the limit or more → warn "Near limit".
 */
export function goalStatus(value: number, target: number, direction: GoalConfig["direction"] = "up", pace?: number | null): GoalStatus {
  const ratio = target > 0 ? value / target : 0;
  const remaining = target - value;
  if (direction === "down") {
    if (value > target) return { ratio, remaining, tone: "bad", verdict: "Over limit" };
    if (pace != null ? ratio > pace + 0.05 : ratio >= 0.85) return { ratio, remaining, tone: "warn", verdict: pace != null ? "Above pace" : "Near limit" };
    return { ratio, remaining, tone: "ok", verdict: "Within limit" };
  }
  if (ratio >= 1) return { ratio, remaining, tone: "ok", verdict: "Reached" };
  if (pace == null) return { ratio, remaining, tone: "neutral", verdict: null };
  if (ratio >= pace) return { ratio, remaining, tone: "ok", verdict: "On track" };
  if (ratio >= pace * 0.75) return { ratio, remaining, tone: "warn", verdict: "Behind" };
  return { ratio, remaining, tone: "bad", verdict: "Far behind" };
}

/** The pace a goal shows: none when switched off or for a single day. */
export const goalPace = (config: Pick<GoalConfig, "pace" | "period">, pace?: number | null): number | null =>
  config.pace === false || config.period === "today" ? null : (pace ?? null);

/** The fill follows the verdict only where it matters: red over a limit, amber when behind; otherwise the data colour. */
export const GOAL_METER: Record<GoalTone, "data" | "warn" | "bad"> = { neutral: "data", ok: "data", warn: "warn", bad: "bad" };
