import type { Field } from "@/lib/db/schema";
import type { SummaryCardConfig, SummaryCompareConfig } from "@/lib/registry/components";
import { Chip, Stat } from "@/components/ui";
import { shortNumber, shortValue } from "@/lib/format";
import { Short } from "@/components/ui/Short";
import { cardFill, colorCardProps } from "./color-card";
import { compareChip, SUMMARY_PERIOD as PERIOD, SUMMARY_PREVIOUS as PREVIOUS } from "@storelah/shared/render/summary";

export { compareChip } from "@storelah/shared/render/summary";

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
  /** The previous period's figure up to the same point, when the card compares (`compare: "previous"`). */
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
            <Chip tone={delta.tone} className="tabular-nums">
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
