"use client";

import { cx } from "@/components/ui";
import { distributionSegments, NONE_LABEL, OTHER_LABEL } from "@storelah/shared/capture/distribution";

// The pure half (segments, "other", tableChoices) is shared with the Expo app.
export { tableChoices } from "@storelah/shared/capture/distribution";

/**
 * How likely the decision model thought each option was, as the distribution it returned (sums to ~1): one bar split
 * into a segment per app or table, largest first, all grey except the chosen one in green. Small or surplus options
 * are merged into "other" (the chosen one never is). Shows why an entry went where it went, or why it went nowhere
 * (a wide "none of these"). Hidden when the level was not asked (one app in play).
 *
 * Used by the Notifications entry details, and by a held entry's confirm card and drawer, where `onPick` turns each named option
 * in the legend into a button that chooses it.
 */
export function Distribution({
  title,
  probabilities,
  chosen,
  onPick,
  disabled,
}: {
  title: string;
  probabilities?: Record<string, number>;
  chosen: string | null;
  onPick?: (label: string) => void;
  disabled?: boolean;
}) {
  const segments = distributionSegments(probabilities, chosen, !!onPick);
  if (!segments) return null;
  const pct = (x: { percent: number }) => `${x.percent}%`;
  return (
    <div className="space-y-2">
      <p className="text-xs text-ink-3">{title}</p>
      <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={segments.map((x) => `${x.label} ${pct(x)}`).join(", ")}>
        {segments.map((x) => (
          <span key={x.label} className={cx("h-full min-w-1 transition-[flex-grow] duration-300 first:rounded-l-full last:rounded-r-full", x.picked ? "bg-ok" : "bg-line-strong")} style={{ flexGrow: x.share, flexBasis: 0 }} />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs" role={onPick ? "radiogroup" : undefined} aria-label={onPick ? title : undefined}>
        {segments.map((x) => {
          const body = (
            <>
              <span className={cx("h-2 w-2 shrink-0 rounded-full", x.picked ? "bg-ok" : "bg-line-strong")} aria-hidden />
              <span className={cx("max-w-[10rem] truncate pr-0.5", x.picked ? "font-medium text-ink" : "text-ink-2", (x.label === NONE_LABEL || x.label === OTHER_LABEL) && "italic")}>{x.label}</span>
              <span className={cx("tabular-nums", x.picked ? "font-medium text-ink" : "text-ink-3")}>{pct(x)}</span>
            </>
          );
          return (
            <li key={x.label} className="flex min-w-0 items-center">
              {x.pickable ? (
                <button
                  type="button"
                  role="radio"
                  aria-checked={x.picked}
                  disabled={disabled}
                  onClick={() => onPick!(x.label)}
                  // A larger hit area than the text, without moving it.
                  className="-mx-1.5 -my-1 flex min-w-0 items-center gap-1.5 rounded-[var(--radius-pill)] px-1.5 py-1 transition enabled:hover:bg-surface disabled:cursor-default"
                >
                  {body}
                </button>
              ) : (
                <span className="flex min-w-0 items-center gap-1.5">{body}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
