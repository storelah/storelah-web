/**
 * Progress pieces shared by the number components (goal, leaderboard): the same track and ring as a block view's
 * progress and ranked bars (CustomComponent.tsx), drawn identically, plus a tone (a limit gone over turns red) and
 * an optional pace marker (where the figure should be by today). No hooks, no directive: server or client alike.
 */
import type { CSSProperties } from "react";
import { cx } from "@/components/ui";

/** Fill colour by tone: data by default, the status colours when a goal is behind or over. */
export type MeterTone = "data" | "ok" | "warn" | "bad";

const FILL: Record<MeterTone, string> = {
  data: "bg-gradient-to-r from-data/55 to-data",
  ok: "bg-gradient-to-r from-ok/55 to-ok",
  warn: "bg-gradient-to-r from-warn/55 to-warn",
  bad: "bg-bad",
};
const KNOB: Record<MeterTone, string> = { data: "border-data", ok: "border-ok", warn: "border-warn", bad: "border-bad" };
const STROKE: Record<MeterTone, string> = { data: "stroke-data", ok: "stroke-ok", warn: "stroke-warn", bad: "stroke-bad" };

const clamp01 = (n: number) => Math.min(Math.max(Number.isFinite(n) ? n : 0, 0), 1);

/**
 * A track toward a target, with a knob where it has got to: a soft recessed groove, a fill that grows in from the
 * left, faint notches at each quarter, and a round knob. `marker` (0..1) draws a thin upright tick across the
 * groove: the pace a goal should be at by today.
 */
export function Track({
  ratio,
  tone = "data",
  size = "md",
  notches = true,
  marker,
}: {
  ratio: number;
  tone?: MeterTone;
  size?: "sm" | "md";
  notches?: boolean;
  marker?: number;
}) {
  const r = clamp01(ratio);
  const groove = size === "md" ? "h-3" : "h-2.5";
  const knob = size === "md" ? "h-5 w-5 border-[3px]" : "h-4 w-4 border-[2.5px]";
  return (
    // Padding on both sides gives the knob room at 0% and 100% without leaving the card.
    <div className="px-2.5">
      <div className={cx("relative rounded-[var(--radius-pill)] bg-surface-2 shadow-[inset_0_1px_2px_rgb(0_0_0_/_0.08)]", groove)}>
        {notches &&
          [0.25, 0.5, 0.75]
            .filter((n) => n > r + 0.03)
            .map((n) => (
              <span key={n} className="absolute top-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink-3/30" style={{ left: `${n * 100}%` }} aria-hidden />
            ))}
        <div className={cx("track-grow relative h-full rounded-[var(--radius-pill)]", FILL[tone])} style={{ width: `${r * 100}%` }}>
          {r > 0 && (
            <span
              className={cx("absolute right-0 top-1/2 translate-x-1/2 -translate-y-1/2 rounded-full bg-data-ink shadow-[0_2px_6px_rgb(0_0_0_/_0.18)]", knob, KNOB[tone])}
              aria-hidden
            />
          )}
        </div>
        {marker != null && (
          <span
            className="absolute -top-1.5 -bottom-1.5 w-0.5 -translate-x-1/2 rounded-full bg-ink-2"
            style={{ left: `${clamp01(marker) * 100}%` }}
            title="Expected by today"
            aria-hidden
          />
        )}
      </div>
    </div>
  );
}

/** A ring toward a target. `marker` (0..1): a short tick across the ring at the pace for today. */
export function Ring({ ratio, tone = "data", marker, size = 64 }: { ratio: number; tone?: MeterTone; marker?: number; size?: number }) {
  const r = 25;
  const c = 2 * Math.PI * r;
  const m = marker != null ? clamp01(marker) * 2 * Math.PI : null;
  return (
    <svg viewBox="0 0 64 64" className="shrink-0 -rotate-90" style={{ width: size, height: size }} aria-hidden>
      <circle cx="32" cy="32" r={r} fill="none" strokeWidth="8" className="stroke-surface-2" />
      <circle
        cx="32"
        cy="32"
        r={r}
        fill="none"
        strokeWidth="8"
        strokeLinecap="round"
        className={cx("ring-grow", STROKE[tone])}
        strokeDasharray={`${c * clamp01(ratio)} ${c}`}
        style={{ "--ring-c": c } as CSSProperties}
      />
      {m != null && (
        <line
          x1={32 + 19 * Math.cos(m)}
          y1={32 + 19 * Math.sin(m)}
          x2={32 + 31 * Math.cos(m)}
          y2={32 + 31 * Math.sin(m)}
          strokeWidth="2"
          strokeLinecap="round"
          className="stroke-ink-2"
        />
      )}
    </svg>
  );
}
