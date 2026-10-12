/**
 * A leaderboard (src/lib/registry/types/leaderboard.ts, leaderboard@1): the top groups of a field by an aggregate, largest
 * first, each with its rank, its value (money or a unit when the aggregated field has one) and a bar proportional to
 * the leader, the same track as a block view's ranked bars. No server-only imports: the docs draw it too.
 */
import type { Field } from "@/lib/db/schema";
import type { SeriesPoint } from "@/lib/records";
import type { LeaderboardConfig } from "@/lib/registry/components";
import { CardTitle, cx } from "@/components/ui";
import { cardFill, ColorCard } from "./color-card";
import { Short } from "@/components/ui/Short";
import { shortNumber, shortValue } from "@/lib/format";
import { Track } from "./meters";

const PERIOD: Record<NonNullable<LeaderboardConfig["period"]>, string> = { today: "Today", week: "This week", month: "This month", year: "This year", all: "All time" };

export function LeaderboardComponent({
  title,
  config,
  points,
  field,
  colors,
}: {
  title: string;
  config: LeaderboardConfig;
  /** Largest first, at most `limit` (seriesData with order "value_desc"). */
  points: SeriesPoint[];
  /** The aggregated field, for money or a unit. Absent for a count. */
  field?: Field;
  /** The app palette's series colours; the first fills a colour card (`card: "color"`). */
  colors?: string[];
}) {
  const top = Math.max(...points.map((p) => p.value), 0);
  const shown = (n: number) => (config.aggregate === "count" || !field ? shortNumber(n) : shortValue(n, field));
  return (
    <ColorCard fill={cardFill(config.card, colors)} className="flex flex-col">
      <CardTitle hint={PERIOD[config.period ?? "all"]}>{title}</CardTitle>
      {points.length === 0 ? (
        <p className="py-6 text-center text-sm text-ink-3">No entries yet.</p>
      ) : (
        <ol className="space-y-3.5">
          {points.map((p, i) => (
            <li key={`${p.label}-${i}`} className="flex items-center gap-3">
              <span
                className={cx(
                  "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-medium tabular-nums",
                  i === 0 ? "bg-data text-data-ink" : "bg-surface text-ink-2",
                )}
              >
                {i + 1}
              </span>
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="truncate text-ink">{p.label === "(none)" ? "Not set" : p.label}</span>
                  <span className="shrink-0 tabular-nums text-ink">
                    <Short {...shown(p.value)} />
                  </span>
                </div>
                <div className="-mx-2.5">
                  <Track ratio={top > 0 ? p.value / top : 0} size="sm" notches={false} />
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </ColorCard>
  );
}
