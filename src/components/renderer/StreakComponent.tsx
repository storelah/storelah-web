/**
 * A streak (src/lib/registry/types/streak.ts, streak@1): the current run of consecutive days with an entry (or with the
 * day's total reaching `min`), the best run, and the last 14 days as a strip of dots, today ringed. A streak still
 * counts while today is empty; the chip then nudges to log today. No server-only imports: the docs draw it too.
 */
import { HugeiconsIcon } from "@hugeicons/react";
import { FireIcon } from "@hugeicons/core-free-icons";
import type { Field } from "@/lib/db/schema";
import type { Streak } from "@/lib/records";
import type { StreakConfig } from "@/lib/registry/components";
import { CardTitle, Chip, cx } from "@/components/ui";
import { cardFill, ColorCard } from "./color-card";
import { formatValue } from "@/lib/format";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "5 Oct", from the date's own numbers (never Intl text, which differs between server and browser). */
const dayName = (day: string) => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
const days = (n: number) => (n === 1 ? "day" : "days");

export function StreakComponent({
  title,
  config,
  streak,
  days: strip,
  today,
  field,
  colors,
}: {
  title: string;
  config: StreakConfig;
  streak: Streak;
  /** The last 14 days, oldest first, ending today. */
  days: { day: string; met: boolean }[];
  today: string;
  /** The `field` of a minimum-per-day streak, to say "≥ 2,000 ml". */
  field?: Field;
  /** The app palette's series colours; the first fills a colour card (`card: "color"`). */
  colors?: string[];
}) {
  const live = streak.current > 0;
  const doneToday = streak.lastDay === today;
  const rule = config.field && config.min != null ? `${formatValue(config.min, field) || config.min} or more a day` : null;
  return (
    <ColorCard fill={cardFill(config.card, colors)} className="flex flex-col">
      <CardTitle hint={rule ?? undefined}>{title}</CardTitle>
      <div className="flex items-center gap-4">
        <span
          className={cx("inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full", live ? "bg-warn/15 text-warn" : "bg-surface-2 text-ink-3")}
          aria-hidden
        >
          <HugeiconsIcon icon={FireIcon} size={26} strokeWidth={1.7} />
        </span>
        <div className="min-w-0">
          <p className="text-ink">
            <span className="text-3xl font-normal tracking-tight">{streak.current}</span>
            <span className="ml-1.5 text-sm text-ink-2">
              {days(streak.current)}
              {config.label && <span className="text-ink-3"> of {config.label}</span>}
            </span>
          </p>
          <p className="mt-0.5 text-xs text-ink-3">
            {streak.best > 0 ? `Best ${streak.best} ${days(streak.best)}` : "No streak yet: start today"}
          </p>
        </div>
        <div className="ml-auto shrink-0">
          {doneToday ? <Chip tone="ok">Done today</Chip> : live ? <Chip tone="warn">Log today</Chip> : null}
        </div>
      </div>

      <div className="mt-auto pt-5">
        <div className="grid grid-cols-14 gap-1">
          {strip.map((d) => (
            <span
              key={d.day}
              title={`${dayName(d.day)}${d.met ? "" : ": nothing"}`}
              className={cx(
                "aspect-square w-full max-w-5 justify-self-center rounded-full",
                d.met ? "bg-data" : "bg-surface-2",
                d.day === today && "ring-2 ring-ink-3/40 ring-offset-1 ring-offset-bg",
              )}
            />
          ))}
        </div>
        <div className="mt-2 flex justify-between text-[11px] text-ink-3">
          <span>{strip[0] ? dayName(strip[0].day) : ""}</span>
          <span>Today</span>
        </div>
      </div>
    </ColorCard>
  );
}
