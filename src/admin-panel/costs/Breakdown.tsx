/**
 * Where the money went, as one stacked bar per whole: ASR / TTS / LLM building / LLM ingestion / Jev / other in their
 * fixed colours, 2px gaps
 * between segments, rounded ends. Plain HTML so it renders on the server in Payload's frame; hovering a segment names
 * it with its amount and share, and the figures are always written out beside it (legend or table), never colour alone.
 */
import type { CostBreakdown } from "@/lib/usage/costs";
import { COMPONENTS, usd } from "./costs-format";

const pct = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 1000) / 10 : 0);

function Segments({ breakdown, total, height }: { breakdown: CostBreakdown; total: number; height: string }) {
  const parts = COMPONENTS.filter((c) => breakdown[c.key] > 0);
  return (
    <div className={`flex w-full gap-[2px] ${height}`}>
      {parts.map((c) => (
        <div
          key={c.key}
          className="min-w-[3px] first:rounded-l-[4px] last:rounded-r-[4px]"
          style={{ flexGrow: breakdown[c.key], flexBasis: 0, backgroundColor: c.color }}
          title={`${c.label}: ${usd(breakdown[c.key])} (${pct(breakdown[c.key], total)}%)`}
        />
      ))}
    </div>
  );
}

/** The period's breakdown: a full-width bar and, under it, a legend that carries each component's amount and share. */
export function BreakdownChart({ breakdown, total }: { breakdown: CostBreakdown; total: number }) {
  return (
    <div className="space-y-4">
      <Segments breakdown={breakdown} total={total} height="h-4" />
      <ul className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 xl:grid-cols-6">
        {COMPONENTS.map((c) => (
          <li key={c.key} className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-ink-2">
              <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: c.color }} aria-hidden />
              <span className="truncate">{c.label}</span>
            </div>
            <p className="mt-0.5 text-sm text-ink tabular-nums">
              {usd(breakdown[c.key])} <span className="text-xs text-ink-3">{pct(breakdown[c.key], total)}%</span>
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * A row's cost as a thin bar whose length is its share of the largest row (`max`), split by component: the per-user
 * table reads as a stacked bar chart with its numbers beside it.
 */
export function BreakdownSpark({ breakdown, total, max }: { breakdown: CostBreakdown; total: number; max: number }) {
  const width = max > 0 ? Math.max(2, (total / max) * 100) : 0;
  if (total <= 0) return <div className="h-1.5 w-full rounded-full bg-surface" />;
  return (
    <div className="w-full" style={{ maxWidth: `${width}%` }}>
      <Segments breakdown={breakdown} total={total} height="h-1.5" />
    </div>
  );
}

/** The breakdown written out on one line, the components with no cost left out: "ASR $0.0021 · LLM ingest $0.0102". */
export function BreakdownInline({ breakdown }: { breakdown: CostBreakdown }) {
  const parts = COMPONENTS.filter((c) => breakdown[c.key] > 0);
  if (parts.length === 0) return <span className="text-ink-3">No billed calls</span>;
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1">
      {parts.map((c) => (
        <span key={c.key} className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="size-2 rounded-full" style={{ backgroundColor: c.color }} aria-hidden />
          <span title={c.label}>{c.short}</span> <span className="text-ink">{usd(breakdown[c.key])}</span>
        </span>
      ))}
    </span>
  );
}

/** A section whose query failed: said plainly, with the error, instead of taking the whole page down. */
export function ErrorPanel({ what, error }: { what: string; error: unknown }) {
  const message = error instanceof Error ? error.message : String(error);
  return (
    <div role="alert" className="rounded-[var(--radius-md)] bg-bad/10 p-4 text-sm text-bad">
      <p className="font-medium">Could not load {what}.</p>
      <p className="mt-1 font-mono text-xs break-words whitespace-pre-wrap">{message}</p>
    </div>
  );
}
