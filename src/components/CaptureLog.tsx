"use client";

import { useState } from "react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { AiVoiceIcon, Alert02Icon, ArrowDown01Icon, Cancel01Icon, Loading03Icon, Mic01Icon, MinusSignIcon, TextFontIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import type { CaptureLogPage, CaptureLogRow } from "@/lib/apps";
import { useLiveCaptures } from "@/lib/audio/use-live-captures";
import { formatDateTime } from "@/lib/format";
import { Button, Empty, cx } from "@/components/ui";

/** Each outcome as a small coloured mark: a green tick for saved, a red cross for not saved. The words are kept for screen readers, the tooltip and the opened row. */
export const STATUS: Record<string, { text: string; icon: IconSvgElement; tone: string }> = {
  processing: { text: "Working on it", icon: Loading03Icon, tone: "bg-surface text-ink-3" },
  saved: { text: "Saved", icon: Tick02Icon, tone: "bg-ok/10 text-ok" },
  confirmed: { text: "Saved", icon: Tick02Icon, tone: "bg-ok/10 text-ok" },
  failed: { text: "Not saved", icon: Cancel01Icon, tone: "bg-bad/10 text-bad" },
  needs_confirmation: { text: "Needs confirming", icon: Alert02Icon, tone: "bg-warn/10 text-warn" },
  discarded: { text: "Discarded", icon: MinusSignIcon, tone: "bg-surface text-ink-3" },
  // A question, a correction or a chat: nothing to save, the voice agent replied (src/lib/audio/handoff.ts).
  handed_off: { text: "Answered by voice", icon: AiVoiceIcon, tone: "bg-data/10 text-data" },
};

function StatusMark({ status }: { status: string }) {
  const s = STATUS[status] ?? STATUS.failed;
  return (
    <span role="img" aria-label={s.text} title={s.text} className={cx("flex h-6 w-6 items-center justify-center rounded-full", s.tone)}>
      <HugeiconsIcon icon={s.icon} size={14} strokeWidth={2.4} />
    </span>
  );
}

const STAGES: [string, string][] = [
  ["transcribe", "Speech to text"],
  ["decide", "Decide"],
  ["extract", "Extract"],
  ["total", "Total"],
];

/** "2 Oct, 4:41 am": the same text on the server and in every browser. */
const when = (at: Date | string) => formatDateTime(at, false);

/**
 * What was said or typed, newest first, as a plain table. A row opens to the recording
 * itself and the details stored with it. `appId` limits it to one app (the Recordings
 * view); without it each row also says which app it was filed under. The Logs page draws its own
 * notification-style list (src/app/logs/LogsFeed.tsx) and reuses Details and STATUS from here.
 */
export function CaptureLog({ initial, appId }: { initial: CaptureLogPage; appId?: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<{ base: CaptureLogPage; more: CaptureLogRow[]; cursor: string | null }>({ base: initial, more: [], cursor: initial.nextCursor });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A refresh hands in a new first page; pages fetched on top of the old one are dropped.
  const { more, cursor } = loaded.base === initial ? loaded : { more: [], cursor: initial.nextCursor };
  const rows = [...initial.rows, ...more];
  // Background processing: rows still "processing" turn into their outcome without a reload.
  useLiveCaptures(rows.some((c) => c.status === "processing"));

  async function loadMore() {
    if (!cursor) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/captures?cursor=${encodeURIComponent(cursor)}${appId ? `&app=${appId}` : ""}`);
      const json = (await res.json()) as CaptureLogPage & { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Could not load more.");
      setLoaded({ base: initial, more: [...more, ...json.rows], cursor: json.nextCursor });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (rows.length === 0) return <Empty>Nothing said yet. Hold the button below and talk.</Empty>;
  // One grid template for the header and every row. Columns that are hidden on small screens are
  // simply not grid items there, so the remaining ones always fill the width.
  const grid = cx(
    "grid items-center gap-x-4 px-4",
    appId
      ? "grid-cols-[minmax(0,1fr)_2.75rem_1rem] sm:grid-cols-[minmax(0,1fr)_8.5rem_2.75rem_1rem]"
      : "grid-cols-[minmax(0,1fr)_2.75rem_1rem] sm:grid-cols-[minmax(0,1fr)_8.5rem_2.75rem_1rem] md:grid-cols-[minmax(0,1fr)_14rem_8.5rem_2.75rem_1rem]",
  );
  return (
    <div className="space-y-3">
      <div role="table" aria-label="What was said" className="overflow-hidden rounded-[var(--radius-md)] border border-line text-sm">
        <div role="row" className={cx(grid, "bg-surface py-3 text-xs font-medium text-ink-3")}>
          <span role="columnheader">Said</span>
          {!appId && (
            <span role="columnheader" className="max-md:hidden">
              App
            </span>
          )}
          <span role="columnheader" className="max-sm:hidden">
            When
          </span>
          <span role="columnheader">Status</span>
          <span aria-hidden />
        </div>
        {rows.map((c) => {
          const expanded = open === c.id;
          const filed = c.appName ? `${c.appName}${c.collectionLabel ? ` › ${c.collectionLabel}` : ""}` : null;
          return (
            <div key={c.id} role="rowgroup" className="border-t border-line">
              <button
                type="button"
                role="row"
                aria-expanded={expanded}
                onClick={() => setOpen(expanded ? null : c.id)}
                className={cx(grid, "w-full py-3.5 text-left outline-none transition hover:bg-surface/60 focus-visible:bg-surface/60")}
              >
                <span role="cell" className="flex min-w-0 items-center gap-2.5 text-ink">
                  <span className="shrink-0 text-ink-3" title={c.kind === "voice" ? "Spoken" : "Typed"}>
                    <HugeiconsIcon icon={c.kind === "voice" ? Mic01Icon : TextFontIcon} size={15} strokeWidth={1.8} />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{c.transcript || <em className="text-ink-3">{c.status === "processing" ? "Listening back…" : "Nothing heard"}</em>}</span>
                </span>
                {!appId && (
                  <span role="cell" className="truncate text-ink-2 max-md:hidden">
                    {filed ?? <span className="text-ink-3">—</span>}
                  </span>
                )}
                <span role="cell" className="whitespace-nowrap text-ink-3 max-sm:hidden">
                  {when(c.createdAt)}
                </span>
                <span role="cell">
                  <StatusMark status={c.status} />
                </span>
                <HugeiconsIcon icon={ArrowDown01Icon} size={16} strokeWidth={1.8} className={cx("text-ink-3 transition-transform", expanded && "rotate-180")} />
              </button>
              {expanded && (
                <div className="px-4 pb-5 pt-1">
                  <Details capture={c} filed={filed} />
                </div>
              )}
            </div>
          );
        })}
      </div>
      {(cursor || error) && (
        <div className="flex items-center justify-end gap-3">
          {error && <p className="text-xs text-bad">{error}</p>}
          {cursor && (
            <Button size="sm" variant="secondary" onClick={loadMore} disabled={busy}>
              {busy ? "Loading…" : "Load more"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** An opened entry: what was said, the recording when one was kept, and the details stored with it. Also used by the Logs page. */
export function Details({ capture: c, filed }: { capture: CaptureLogRow; filed: string | null }) {
  const d = c.decision as { model?: string; language?: string };
  const meta: [string, string][] = [
    ["Status", (STATUS[c.status] ?? STATUS.failed).text],
    ["When", when(c.createdAt)],
    ...(filed ? [["Filed under", filed] as [string, string]] : []),
    ["Confidence", `${(c.confidence * 100).toFixed(0)}%`],
    ...(d.model ? [["Model", d.model] as [string, string]] : []),
    ...(d.language ? [["Language", d.language] as [string, string]] : []),
    ...STAGES.filter(([k]) => c.timings?.[k] != null).map(([k, label]) => [label, `${c.timings[k]} ms`] as [string, string]),
    ...(c.error ? [["Note", c.error] as [string, string]] : []),
  ];
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink">{c.transcript ? `“${c.transcript}”` : "Nothing heard."}</p>
      {c.kind === "voice" && c.mediaKey ? (
        // preload="none": the file is fetched only when the user presses play.
        <audio controls preload="none" src={`/api/captures/${c.id}/audio`} className="h-10 w-full max-w-md" />
      ) : (
        <p className="text-xs text-ink-3">{c.kind === "voice" ? "The recording was not kept." : "Typed, so there is no recording."}</p>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-8 gap-y-2 text-sm">
        {meta.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-ink-3">{k}</dt>
            <dd className="text-ink-2">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
