"use client";

import { cx } from "@/components/ui";

const NONE_LABEL = "none of these";
const OTHER_LABEL = "other";

/** Options below this share, or past the first MAX_SEGMENTS, are merged into "other" so every segment stays legible. */
const MIN_SHARE = 0.05;
const MAX_SEGMENTS = 4;

/**
 * How likely the decision model thought each option was, as the distribution it returned (sums to ~1): one bar split
 * into a segment per app or table, largest first, all grey except the chosen one in green. Small or surplus options
 * are merged into "other" (the chosen one never is). Shows why an entry went where it went, or why it went nowhere
 * (a wide "none of these"). Hidden when the level was not asked (one app in play).
 *
 * Used by the Logs entry details, and by a held entry's confirm card and drawer, where `onPick` turns each named option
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
  const all = Object.entries(probabilities ?? {})
    .filter(([, p]) => Number.isFinite(p) && p > 0)
    .sort(([, pa], [, pb]) => pb - pa);
  if (all.length < 2) return null;
  const isChosen = (label: string) => label === chosen || (label === NONE_LABEL && chosen === null);
  const kept = all.filter(([label, p], i) => isChosen(label) || (p >= MIN_SHARE && i < MAX_SEGMENTS) || (onPick && label !== NONE_LABEL && label !== OTHER_LABEL));
  const rest = all.filter((e) => !kept.includes(e)).reduce((sum, [, p]) => sum + p, 0);
  const segments = [...kept.map(([label, p]) => ({ label, p, picked: isChosen(label) })), ...(rest > 0 ? [{ label: OTHER_LABEL, p: rest, picked: false }] : [])];
  const total = segments.reduce((sum, x) => sum + x.p, 0);
  const pct = (p: number) => `${Math.round((p / total) * 100)}%`;
  const pickable = (label: string) => !!onPick && label !== NONE_LABEL && label !== OTHER_LABEL;
  return (
    <div className="space-y-2">
      <p className="text-xs text-ink-3">{title}</p>
      <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={segments.map((x) => `${x.label} ${pct(x.p)}`).join(", ")}>
        {segments.map((x) => (
          <span key={x.label} className={cx("h-full min-w-1 transition-[flex-grow] duration-300 first:rounded-l-full last:rounded-r-full", x.picked ? "bg-ok" : "bg-line-strong")} style={{ flexGrow: x.p, flexBasis: 0 }} />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs" role={onPick ? "radiogroup" : undefined} aria-label={onPick ? title : undefined}>
        {segments.map((x) => {
          const body = (
            <>
              <span className={cx("h-2 w-2 shrink-0 rounded-full", x.picked ? "bg-ok" : "bg-line-strong")} aria-hidden />
              <span className={cx("max-w-[10rem] truncate pr-0.5", x.picked ? "font-medium text-ink" : "text-ink-2", (x.label === NONE_LABEL || x.label === OTHER_LABEL) && "italic")}>{x.label}</span>
              <span className={cx("tabular-nums", x.picked ? "font-medium text-ink" : "text-ink-3")}>{pct(x.p)}</span>
            </>
          );
          return (
            <li key={x.label} className="flex min-w-0 items-center">
              {pickable(x.label) ? (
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

/**
 * Tables offered for a held entry, as Distribution's input: each named by its app ("App › Table" when one app offers
 * two), the probability left over shown as "other" so the shares stay true (38% stays 38%, not 55% of two). `idOf`
 * maps a picked label back to its collection.
 */
export function tableChoices(options: { collectionId: string; app: string; table: string; p: number }[]) {
  const dup = (app: string) => options.filter((o) => o.app === app).length > 1;
  const labelOf = (o: (typeof options)[number]) => (o.app && !dup(o.app) ? o.app : `${o.app ? `${o.app} › ` : ""}${o.table}`);
  const probabilities: Record<string, number> = Object.fromEntries(options.map((o) => [labelOf(o), o.p]));
  const rest = 1 - options.reduce((sum, o) => sum + o.p, 0);
  if (rest > 0.005) probabilities[OTHER_LABEL] = rest;
  return {
    probabilities,
    label: (collectionId: string | null | undefined) => {
      const o = options.find((x) => x.collectionId === collectionId);
      return o ? labelOf(o) : null;
    },
    idOf: (label: string) => options.find((o) => labelOf(o) === label)?.collectionId ?? null,
  };
}
