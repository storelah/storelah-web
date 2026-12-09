"use client";

/**
 * One entry the voice agent saved or asked about (an IngestEvent, agent/contracts.ts): its status, the table, the
 * values, how sure the router was, and the other tables it weighed, as small probability bars in the same greys and
 * green as the Notifications page's distributions. Actions go back to the agent as RPCs: Confirm a pending entry, Undo a saved
 * one, or move it to another table.
 */
import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Tick02Icon, Undo02Icon } from "@hugeicons/core-free-icons";
import type { IngestEvent, IngestEventStatus } from "../../../agent/contracts";
import type { IngestColumn } from "@storelah/shared/voice/contracts";
import { Button, Chip, cx } from "@/components/ui";
import { timeOfDay } from "@storelah/shared/logs/days";
import { INGEST_STATUS_LABEL, pct, topAlternatives } from "@storelah/shared/voice/session";
import { locationText } from "@storelah/shared/location";
import { formatValue } from "@/lib/format";
import { notePlain } from "@storelah/shared/notes/rich";
import { isNoteField } from "@storelah/shared/registry/fields";

const TONE: Record<IngestEventStatus, "ok" | "warn" | "neutral"> = {
  saved: "ok",
  confirmed: "ok",
  updated: "ok",
  moved: "ok",
  needs_clarification: "warn",
  undone: "neutral",
};

export type TableOption = { key: string; label: string };

/**
 * A value as the card shows it: through the shared formatValue with its column (a place by its words, a choice by its
 * label, an amount with its currency), as the Expo card does. An object without a column is read as a place, never
 * printed as JSON (it could hold coordinates).
 */
function valueText(v: unknown, column?: IngestColumn): string {
  if (v == null || v === "") return "—";
  if (Array.isArray(v)) return v.map((x) => valueText(x, column)).join(", ");
  // A note's plain words (round 97): never its ** marks.
  if (column && isNoteField(column)) return notePlain(String(v)) || "—";
  if (column) return formatValue(v, column) || "—";
  if (typeof v === "object") return locationText(v) || "—";
  return String(v);
}

/** A labelled bar: the chosen table in green, the others grey. */
function Bar({ label, p, picked }: { label: string; p: number; picked: boolean }) {
  return (
    <li className="grid grid-cols-[minmax(0,7rem)_1fr_2.5rem] items-center gap-3 text-xs">
      <p className={cx("truncate", picked ? "font-medium text-ink" : "text-ink-2")}>{label}</p>
      <div className="h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
        <div className={cx("h-full rounded-full", picked ? "bg-ok" : "bg-line-strong")} style={{ width: pct(Math.max(0, Math.min(1, p))) }} />
      </div>
      <p className={cx("text-right tabular-nums", picked ? "font-medium text-ink" : "text-ink-3")}>{pct(p)}</p>
    </li>
  );
}

export function IngestEventCard({
  event,
  tables,
  disabled,
  onConfirm,
  onUndo,
  onReassign,
}: {
  event: IngestEvent;
  /** Every table this session has seen (from events and their alternatives), to move an entry to. */
  tables: TableOption[];
  disabled: boolean;
  onConfirm: (turnId: string) => Promise<void>;
  onUndo: (recordId: string) => Promise<void>;
  onReassign: (recordId: string, tableKey: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState<"confirm" | "undo" | "move" | null>(null);
  const [target, setTarget] = useState("");
  const status = event.status in TONE ? event.status : "saved";
  const fields = Object.entries(event.fields ?? {});
  const alternatives = topAlternatives(event);
  const moveTo = tables.filter((t) => t.key !== event.table_key);
  const live = event.status !== "undone" && event.status !== "needs_clarification";
  // "4:41 pm" in APP_TZ, as Notifications shows the same entry; blank for an unreadable `at` (timeOfDay throws on one).
  const at = new Date(event.at);
  const time = Number.isNaN(at.getTime()) ? "" : timeOfDay(at);

  async function run(kind: "confirm" | "undo" | "move", action: () => Promise<void>) {
    setBusy(kind);
    try {
      await action();
      if (kind === "move") setTarget("");
    } finally {
      setBusy(null);
    }
  }

  return (
    <li className={cx("surface space-y-4 p-4 sm:p-5", event.status === "undone" && "opacity-60")}>
      <header className="flex flex-wrap items-center gap-2">
        <Chip tone={TONE[status]}>{INGEST_STATUS_LABEL[status]}</Chip>
        <h3 className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{event.table ?? "No table yet"}</h3>
        <time dateTime={event.at} className="text-xs text-ink-3 tabular-nums">
          {time}
        </time>
      </header>

      {event.said && <p className="text-sm text-ink-2">“{event.said}”</p>}

      {fields.length > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          {fields.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-ink-3">{k}</dt>
              <dd className="min-w-0 break-words text-ink">{valueText(v, event.columns?.find((c) => c.key === k))}</dd>
            </div>
          ))}
        </dl>
      )}

      {(event.confidence != null || alternatives.length > 0) && (
        <section aria-label="How sure" className="space-y-2">
          <p className="text-xs text-ink-3">
            Which table{event.confidence != null && <> · confidence {pct(event.confidence)}</>}
          </p>
          {alternatives.length > 0 && (
            <ul className="space-y-1.5">
              {alternatives.map((a) => (
                <Bar key={a.table_key} label={a.table} p={a.probability} picked={a.table_key === event.table_key} />
              ))}
            </ul>
          )}
        </section>
      )}

      <footer className="flex flex-wrap items-center gap-2">
        {event.status === "needs_clarification" && (
          <Button size="sm" disabled={disabled || busy != null} onClick={() => run("confirm", () => onConfirm(event.turn_id))}>
            <HugeiconsIcon icon={Tick02Icon} size={16} strokeWidth={2} />
            {busy === "confirm" ? "Confirming…" : "Confirm"}
          </Button>
        )}
        {live && event.record_id && (
          <>
            <Button size="sm" variant="secondary" disabled={disabled || busy != null} onClick={() => run("undo", () => onUndo(event.record_id!))}>
              <HugeiconsIcon icon={Undo02Icon} size={16} strokeWidth={2} />
              {busy === "undo" ? "Undoing…" : "Undo"}
            </Button>
            {moveTo.length > 0 && (
              <form
                className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (target) void run("move", () => onReassign(event.record_id!, target));
                }}
              >
                <label className="sr-only" htmlFor={`move-${event.turn_id}`}>
                  Move to table
                </label>
                <select
                  id={`move-${event.turn_id}`}
                  className="input h-9 min-w-0 flex-1 py-0 sm:w-44"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  disabled={disabled || busy != null}
                >
                  <option value="">Move to…</option>
                  {moveTo.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <Button size="sm" variant="secondary" type="submit" disabled={disabled || busy != null || !target}>
                  {busy === "move" ? "Moving…" : "Move"}
                </Button>
              </form>
            )}
          </>
        )}
      </footer>
    </li>
  );
}
