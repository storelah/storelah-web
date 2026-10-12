/**
 * A goal (src/lib/registry/types/goal.ts, goal@1): one aggregate over a period against a target, as a progress bar, a
 * ring or a half-dial. Shows the figure over the target, how far along it is, what remains (or how far over a limit),
 * and a verdict chip. With a pace (week / month / year), a tick marks where an even pace would be by today and the
 * verdict compares against it. No server-only imports: the docs draw it with sample numbers.
 */
import type { ReactNode } from "react";
import type { Field } from "@/lib/db/schema";
import type { GoalConfig } from "@/lib/registry/components";
import { CardTitle, Chip, Eyebrow } from "@/components/ui";
import { Short } from "@/components/ui/Short";
import { shortNumber, shortValue } from "@/lib/format";
import { GoalGauge } from "./GoalGauge";
import { Ring, Track, type MeterTone } from "./meters";
import { cardFill, ColorCard } from "./color-card";

const PERIOD: Record<GoalConfig["period"], string> = { today: "Today", week: "This week", month: "This month", year: "This year" };

type ChipTone = "neutral" | "ok" | "warn" | "bad";

export type GoalStatus = {
  /** value / target; may exceed 1. */
  ratio: number;
  tone: ChipTone;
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

/** The fill follows the verdict only where it matters: red over a limit, amber when behind; otherwise the data colour. */
const METER: Record<ChipTone, MeterTone> = { neutral: "data", ok: "data", warn: "warn", bad: "bad" };

export function GoalComponent({
  title,
  config,
  value,
  pace,
  field,
  colors,
}: {
  title: string;
  config: GoalConfig;
  value: number;
  /** Share of the period elapsed (0..1) when the goal shows a pace; null or absent otherwise. */
  pace?: number | null;
  /** The aggregated field, for money or a unit. Absent for a count. */
  field?: Field;
  colors?: string[];
}) {
  const fill = cardFill(config.card, colors);
  const style = config.style ?? "bar";
  const direction = config.direction ?? "up";
  const shownPace = config.pace === false || config.period === "today" ? null : (pace ?? null);
  const status = goalStatus(value, config.target, direction, shownPace);
  const amount = (n: number): ReactNode => <Short {...(config.aggregate === "count" || !field ? shortNumber(n) : shortValue(n, field))} />;
  const pct = `${Math.round(status.ratio * 100)}%`;
  const meter = METER[status.tone];
  const rest =
    direction === "down"
      ? status.remaining >= 0
        ? <>{amount(status.remaining)} left</>
        : <>{amount(-status.remaining)} over</>
      : status.remaining > 0
        ? <>{amount(status.remaining)} to go</>
        : <>Target met</>;
  const chip = status.verdict && <Chip tone={status.tone}>{status.verdict}</Chip>;
  const figure = (
    <p className="truncate text-ink">
      <span className="text-3xl font-normal tracking-tight">{amount(value)}</span>
      <span className="ml-1.5 text-sm text-ink-3">
        {direction === "down" ? "of" : "/"} {amount(config.target)}
      </span>
    </p>
  );
  const footer = (
    <p className="text-xs text-ink-3">
      {pct} · {rest}
      {shownPace != null && <> · expected by today {Math.round(shownPace * 100)}%</>}
    </p>
  );

  return (
    <ColorCard fill={fill} className="flex flex-col">
      <CardTitle hint={PERIOD[config.period]}>{title}</CardTitle>
      {style === "ring" ? (
        <div className="mt-auto flex items-center gap-4">
          <div className="relative">
            <Ring ratio={status.ratio} tone={meter} marker={shownPace ?? undefined} size={72} />
            <span className="absolute inset-0 flex items-center justify-center text-sm font-medium text-ink">{pct}</span>
          </div>
          <div className="min-w-0 space-y-1.5">
            {config.label && <Eyebrow>{config.label}</Eyebrow>}
            <p className="truncate text-ink">
              <span className="text-2xl font-normal tracking-tight">{amount(value)}</span>
              <span className="ml-1.5 text-sm text-ink-3">of {amount(config.target)}</span>
            </p>
            <p className="text-xs text-ink-3">{rest}</p>
            {chip}
          </div>
        </div>
      ) : style === "gauge" ? (
        <div className="mt-auto space-y-1">
          <GoalGauge ratio={status.ratio} tone={meter} pace={shownPace} colors={colors} onColor={!!fill} />
          <div className="-mt-6 flex flex-col items-center gap-2 text-center">
            {config.label && <Eyebrow>{config.label}</Eyebrow>}
            <p className="text-sm text-ink">
              {amount(value)} <span className="text-ink-3">of {amount(config.target)}</span>
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {chip}
              <span className="text-xs text-ink-3">{rest}</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-auto space-y-3">
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              {config.label && <Eyebrow>{config.label}</Eyebrow>}
              {figure}
            </div>
            <div className="shrink-0 pb-1.5">{chip}</div>
          </div>
          <Track ratio={status.ratio} tone={meter} marker={shownPace ?? undefined} />
          {footer}
        </div>
      )}
    </ColorCard>
  );
}
