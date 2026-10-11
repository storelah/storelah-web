import type { Field } from "@/lib/db/schema";
import type { SummaryCardConfig } from "@/lib/registry/components";
import type { SummaryCompareConfig } from "@/lib/registry/metrics";
import { Chip, Stat } from "@/components/ui";
import { shortNumber, shortValue } from "@/lib/format";
import { Short } from "@/components/ui/Short";
import { cardFill, colorCardProps } from "./color-card";

const PERIOD: Record<SummaryCardConfig["period"], string> = { today: "today", week: "this week", month: "this month", year: "this year", all: "all time" };
const PREVIOUS: Record<SummaryCardConfig["period"], string> = { today: "yesterday", week: "last week", month: "last month", year: "last year", all: "" };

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

export function SummaryCard({
  title,
  config,
  value,
  field,
  previous,
  colors,
}: {
  title: string;
  config: SummaryCardConfig & SummaryCompareConfig;
  value: number;
  field?: Field;
  /** The previous period's figure, when the card compares (`compare: "previous"`). */
  previous?: number | null;
  /** The app palette's series colours; the first fills a colour card (`card: "color"`). */
  colors?: string[];
}) {
  const look = colorCardProps(cardFill(config.card, colors));
  // Shortened from 1,000 up so a long figure fits the tile; the exact figure on hover or tap.
  const shown = config.aggregate === "count" || !field ? shortNumber(value) : shortValue(value, field);
  const sub = `${config.aggregate} · ${PERIOD[config.period]}`;
  if (config.compare !== "previous" || previous == null || config.period === "all") {
    return <Stat label={title} value={<Short {...shown} />} sub={sub} {...look} />;
  }
  const delta = compareChip(value, previous, config.goodDirection);
  const before = config.aggregate === "count" || !field ? shortNumber(previous) : shortValue(previous, field);
  return (
    <Stat
      {...look}
      label={title}
      value={<Short {...shown} />}
      sub={
        <span className="flex flex-col gap-1.5">
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <Chip tone={delta.tone} className="px-2 py-0.5 tabular-nums">
              {delta.text}
            </Chip>
            <span>
              vs {PREVIOUS[config.period]} (<Short {...before} />)
            </span>
          </span>
          <span>{sub}</span>
        </span>
      }
    />
  );
}
