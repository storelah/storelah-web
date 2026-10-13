"use client";

/**
 * An entry waiting to be saved, as a two-column table: one row per column, its name in grey on a grey key column and
 * the value in ink on white beside it, so a phone never scrolls sideways and a long value wraps instead of hiding.
 * Values read through formatValue, as in the app's tables; an empty one reads "Empty" in grey italics. A tap on a value
 * edits it in place. Used by a held entry's drawer (one entry) and its Logs confirm card (one list per entry, each
 * removable when there are several). The app's own tables (My data, Recordings) stay tables: this is only the confirm card.
 */
import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { cx } from "@/components/ui";
import type { Field } from "@/lib/db/schema";
import { formatValue } from "@/lib/format";

type Column = Pick<Field, "key" | "label" | "type" | "options">;

export function EntryFields({
  fields,
  rows,
  editable,
  onChange,
}: {
  fields: Column[];
  rows: Record<string, unknown>[];
  editable: boolean;
  onChange: (rows: Record<string, unknown>[]) => void;
}) {
  const several = rows.length > 1;
  return (
    <div className="space-y-4">
      {rows.map((row, n) => (
        <div key={n} className="space-y-2">
          {/* Several entries from one sentence ("nasi lemak and a coffee"): each is numbered, and can be dropped. */}
          {several && (
            <div className="flex items-center justify-between gap-2 px-1">
              <p className="text-xs text-ink-3">
                Entry {n + 1} of {rows.length}
              </p>
              {editable && (
                <button
                  type="button"
                  onClick={() => onChange(rows.filter((_, i) => i !== n))}
                  aria-label={`Remove entry ${n + 1}`}
                  className="flex h-6 w-6 items-center justify-center rounded-full text-ink-3 transition hover:bg-surface hover:text-ink"
                >
                  <HugeiconsIcon icon={Cancel01Icon} size={12} strokeWidth={2} />
                </button>
              )}
            </div>
          )}
          <dl className="divide-y divide-line overflow-hidden rounded-[var(--radius-md)] border border-line text-sm">
            {fields.map((f) => (
              // A two-column table: the cells stretch to the row's height, so the grey key column and the divider beside
              // it stay unbroken when a value wraps. The key column is 8rem: 6rem of text inside its padding.
              <div key={f.key} className="grid grid-cols-[8rem_minmax(0,1fr)] items-stretch">
                <dt className="border-r border-line bg-surface px-4 py-3 break-words text-ink-3">{f.label}</dt>
                <dd className="min-w-0 bg-bg px-4 py-3 break-words whitespace-pre-wrap text-ink">
                  <Value field={f} value={row[f.key]} editable={editable} onChange={(v) => onChange(rows.map((r, i) => (i === n ? { ...r, [f.key]: v } : r)))} />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}

/** A value as the list shows it ("Empty", in grey italics, when empty); tapped (when editable) it becomes its input until it loses focus. */
function Value({ field, value, editable, onChange }: { field: Column; value: unknown; editable: boolean; onChange: (v: unknown) => void }) {
  const [editing, setEditing] = useState(false);
  const text = formatValue(value, field);
  if (!editable) return text ? <>{text}</> : <em className="text-ink-3">Empty</em>;
  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        aria-label={`${field.label}: ${text || "empty"}`}
        className="-mx-2 -my-1 block w-[calc(100%+1rem)] rounded-[var(--radius-sm)] px-2 py-1 text-left break-words whitespace-pre-wrap transition hover:bg-surface"
      >
        {text || <em className="text-ink-3">Empty</em>}
      </button>
    );
  }
  const input = "-mx-2 -my-1 block w-[calc(100%+1rem)] rounded-[var(--radius-sm)] bg-surface px-2 py-1 text-ink outline-none";
  const done = () => setEditing(false);
  if (field.type === "select" || field.type === "boolean") {
    const choices = field.type === "boolean" ? [{ value: "true", label: "Yes" }, { value: "false", label: "No" }] : (field.options.choices ?? []);
    return (
      <select
        autoFocus
        className={cx(input, "appearance-none")}
        value={value == null ? "" : String(value)}
        onBlur={done}
        onChange={(e) => {
          onChange(field.type === "boolean" ? (e.target.value === "" ? null : e.target.value === "true") : e.target.value);
          done();
        }}
      >
        <option value="">Empty</option>
        {choices.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
    );
  }
  return (
    <input
      autoFocus
      className={input}
      type={field.type === "number" || field.type === "currency" ? "number" : field.type === "date" ? "date" : "text"}
      step="any"
      inputMode={field.type === "number" || field.type === "currency" ? "decimal" : undefined}
      value={value == null ? "" : String(value)}
      onChange={(e) => onChange(e.target.value)}
      onBlur={done}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
    />
  );
}
