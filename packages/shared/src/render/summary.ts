/** The pure half of a summary card (web: SummaryCard.tsx): its period hint, the comparison's wording and its chip. */
import type { SummaryCardConfig, SummaryCompareConfig } from "../registry/components";
import { periodHint } from "./titles";

/** What the figure covers, as a small hint under it: "This month". */
export const SUMMARY_PERIOD: Record<SummaryCardConfig["period"], string> = { today: "Today", week: "This week", month: "This month", year: "This year", all: "All time" };

/**
 * The period hint of a card titled `title`: none when the title already names the period ("Spent this month"), so a
 * card titled "Total spent" or "Entries" still says what it covers. None for a config without a known period.
 */
export const summaryPeriodHint = (title: string, period: SummaryCardConfig["period"] | undefined): string | undefined =>
  period && period in SUMMARY_PERIOD ? periodHint(title, period, SUMMARY_PERIOD) : undefined;

/** The period a comparison is against: "vs last month". */
export const SUMMARY_PREVIOUS: Record<SummaryCardConfig["period"], string> = { today: "yesterday", week: "last week", month: "last month", year: "last year", all: "" };

/** From this change up, the chip says ">999%" instead of the figure. */
const MAX_PCT = 1000;

/** The chip's tone: green when the figure moved the good way, red the bad way, grey when there is nothing to judge. */
export type CompareTone = "ok" | "bad" | "neutral";

/**
 * The change against the previous period, as a chip: ▲ / ▼ and the percentage. The colour follows the metric's
 * polarity (`goodDirection`): for a normal metric (up, the default) a rise is green and a fall red; for one where lower
 * is better (down: spending, cost, weight) a rise is red and a fall green. Grey when flat, and "New" (grey, no arrow)
 * when there is no previous figure to compare with: a first month of spending is neither good nor bad news. A change
 * of 1000% or more says nothing more: "▲ >999%".
 */
export function compareChip(value: number, previous: number, goodDirection: SummaryCompareConfig["goodDirection"] = "up"): { tone: CompareTone; text: string } {
  const diff = value - previous;
  if (diff === 0) return { tone: "neutral", text: "No change" };
  if (previous === 0) return { tone: "neutral", text: "New" };
  const up = diff > 0;
  const good = up === (goodDirection === "up");
  const pct = Math.abs(diff / previous) * 100;
  const shown = pct >= MAX_PCT ? `>${MAX_PCT - 1}%` : `${pct >= 10 ? Math.round(pct) : Math.round(pct * 10) / 10}%`;
  return { tone: good ? "ok" : "bad", text: `${up ? "▲" : "▼"} ${shown}` };
}
