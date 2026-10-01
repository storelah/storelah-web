"use client";

import { useState } from "react";
import type { Capture } from "@/lib/db/schema";
import { Chip, Empty, cx } from "@/components/ui";

const STATUS: Record<string, { text: string; tone: "ok" | "warn" | "neutral" }> = {
  saved: { text: "Saved", tone: "ok" },
  confirmed: { text: "Saved", tone: "ok" },
  needs_confirmation: { text: "Needs confirming", tone: "warn" },
  discarded: { text: "Discarded", tone: "neutral" },
  failed: { text: "Not saved", tone: "neutral" },
};

const STAGES: [string, string][] = [
  ["transcribe", "Speech to text"],
  ["decide", "Decide"],
  ["extract", "Extract"],
  ["total", "Total"],
];

/** One row per capture; clicking a row reveals the metadata stored with it. */
export function CaptureLog({ captures }: { captures: Capture[] }) {
  const [open, setOpen] = useState<string | null>(null);
  if (captures.length === 0) return <Empty>Nothing captured yet.</Empty>;
  return (
    <div className="surface p-2">
      <ul className="divide-y divide-line">
        {captures.map((c) => {
          const d = c.decision as { target?: { label?: string }; model?: string; language?: string };
          const s = STATUS[c.status];
          const expanded = open === c.id;
          const meta: [string, string][] = [
            ["Source", c.kind === "voice" ? "Voice" : "Text"],
            ...(d.target?.label ? [["Routed to", d.target.label] as [string, string]] : []),
            ["Confidence", `${(c.confidence * 100).toFixed(0)}%`],
            ...(d.model ? [["Model", d.model] as [string, string]] : []),
            ...(d.language ? [["Language", d.language] as [string, string]] : []),
            ...STAGES.filter(([k]) => c.timings?.[k] != null).map(([k, label]) => [label, `${c.timings[k]} ms`] as [string, string]),
            ...(c.error ? [["Error", c.error] as [string, string]] : []),
          ];
          return (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => setOpen(expanded ? null : c.id)}
                aria-expanded={expanded}
                className={cx(
                  "flex w-full items-center gap-4 rounded-[var(--radius-md)] px-4 py-3.5 text-left text-sm transition",
                  expanded ? "bg-surface" : "hover:bg-surface/70",
                )}
              >
                <span className="min-w-0 flex-1 truncate text-ink">{c.transcript || <em className="text-ink-3">Empty</em>}</span>
                <Chip tone={s.tone}>{s.text}</Chip>
              </button>
              {expanded && (
                <dl className="grid gap-x-8 gap-y-2 px-4 pb-4 pt-3 text-sm sm:grid-cols-[auto_1fr]">
                  {meta.map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-ink-3">{k}</dt>
                      <dd className="text-ink-2">{v}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
