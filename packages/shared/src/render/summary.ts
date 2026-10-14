/** The pure half of a summary card (web: SummaryCard.tsx): period wording and the comparison chip. */
import type { SummaryCardConfig, SummaryCompareConfig } from "../registry/components";

/** What the figure covers, after the aggregate: "sum · this month". */
export const SUMMARY_PERIOD: Record<SummaryCardConfig["period"], string> = { today: "today", week: "this week", month: "this month", year: "this year", all: "all time" };
/** The period a comparison is against: "vs last month". */
export const SUMMARY_PREVIOUS: Record<SummaryCardConfig["period"], string> = { today: "yesterday", week: "last week", month: "last month", year: "last year", all: "" };

/** From this change up, the chip says ">999%" instead of the figure. */
const MAX_PCT = 1000;

/**
 * The change against the previous period, as a chip: ▲ / ▼ and the percentage, green when it moved the good way
 * (`goodDirection`, default up), red when it moved the bad way, grey when flat. From nothing (or next to nothing:
 * a change of 1000% or more says nothing more) the percentage is capped: "▲ New" from zero, "▲ >999%" past that.
 */
export function compareChip(value: number, previous: number, goodDirection: SummaryCompareConfig["goodDirection"] = "up") {
  const diff = value - previous;
  if (diff === 0 || (previous === 0 && value === 0)) return { tone: "neutral" as const, text: "No change" };
  const up = diff > 0;
  const good = up === (goodDirection === "up");
  const pct = previous === 0 ? null : Math.abs(diff / previous) * 100;
  const shown = pct == null ? "New" : pct >= MAX_PCT ? `>${MAX_PCT - 1}%` : `${pct >= 10 ? Math.round(pct) : Math.round(pct * 10) / 10}%`;
  return { tone: good ? ("ok" as const) : ("bad" as const), text: `${up ? "▲" : "▼"} ${shown}` };
}
