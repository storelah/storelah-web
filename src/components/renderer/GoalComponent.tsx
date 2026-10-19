/**
 * A goal (src/lib/registry/types/goal.ts, goal@1): one aggregate over a period against a target, as a progress bar, a
 * ring or a half-dial. Shows the figure over the target, how far along it is, what is left of a limit (or how far
 * over), and a verdict chip. "N to go" is not shown: "2 of 4" already says it. The corner names the period only when
 * the title does not, and the inner label shows only when the title does not already say it. With a pace (week / month / year), a tick marks where an even pace would be by today and the
 * verdict compares against it. No server-only imports: the docs draw it with sample numbers.
 */
import type { ReactNode } from "react";
import type { Field } from "@/lib/db/schema";
import type { GoalConfig } from "@/lib/registry/components";
import { CardTitle, Chip, Eyebrow } from "@/components/ui";
import { Short } from "@/components/ui/Short";
import { shortNumber, shortValue } from "@/lib/format";
import { GoalGauge } from "./GoalGauge";
import { Ring, Track } from "./meters";
import { cardFill, ColorCard } from "./color-card";
import { GOAL_METER, GOAL_PERIOD, goalPace, goalStatus } from "@storelah/shared/render/goal";
import { labelBesides, periodHint } from "@storelah/shared/render/titles";

export { goalStatus, type GoalStatus } from "@storelah/shared/render/goal";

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
  const shownPace = goalPace(config, pace);
  const status = goalStatus(value, config.target, direction, shownPace);
  const amount = (n: number): ReactNode => <Short {...(config.aggregate === "count" || !field ? shortNumber(n) : shortValue(n, field))} />;
  const pct = `${Math.round(status.ratio * 100)}%`;
  const meter = GOAL_METER[status.tone];
  // A limit says what is left (or how far over); a target needs nothing more than "2 of 4" and the verdict.
  const rest =
    direction === "down" ? status.remaining >= 0 ? <>{amount(status.remaining)} left</> : <>{amount(-status.remaining)} over</> : null;
  const label = labelBesides(config.label, title);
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
      {pct}
      {rest && <> · {rest}</>}
      {shownPace != null && <> · expected by today {Math.round(shownPace * 100)}%</>}
    </p>
  );

  return (
    <ColorCard fill={fill} className="flex flex-col">
      <CardTitle hint={periodHint(title, config.period, GOAL_PERIOD)}>{title}</CardTitle>
      {style === "ring" ? (
        <div className="mt-auto flex items-center gap-4">
          <div className="relative">
            <Ring ratio={status.ratio} tone={meter} marker={shownPace ?? undefined} size={72} />
            <span className="absolute inset-0 flex items-center justify-center text-sm font-medium text-ink">{pct}</span>
          </div>
          <div className="min-w-0 space-y-1.5">
            {label && <Eyebrow>{label}</Eyebrow>}
            <p className="truncate text-ink">
              <span className="text-2xl font-normal tracking-tight">{amount(value)}</span>
              <span className="ml-1.5 text-sm text-ink-3">of {amount(config.target)}</span>
            </p>
            {rest && <p className="text-xs text-ink-3">{rest}</p>}
            {chip}
          </div>
        </div>
      ) : style === "gauge" ? (
        <div className="mt-auto space-y-1">
          <GoalGauge ratio={status.ratio} tone={meter} pace={shownPace} colors={colors} onColor={!!fill} />
          <div className="-mt-6 flex flex-col items-center gap-2 text-center">
            {label && <Eyebrow>{label}</Eyebrow>}
            <p className="text-sm text-ink">
              {amount(value)} <span className="text-ink-3">of {amount(config.target)}</span>
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {chip}
              {rest && <span className="text-xs text-ink-3">{rest}</span>}
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-auto space-y-3">
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              {label && <Eyebrow>{label}</Eyebrow>}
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
