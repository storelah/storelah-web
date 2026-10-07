"use client";

/**
 * An entry waiting to be saved, as the row it will become: the same table as an app's records (TableComponent: grey
 * header, hairline rows, values through formatValue), scrolling sideways on a phone. A tap on a value edits it in place.
 * Used by a held entry's drawer (one row) and its Logs confirm card (one row per entry).
 */
import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { cx } from "@/components/ui";
import type { Field } from "@/lib/db/schema";
import { formatValue } from "@/lib/format";

type Column = Pick<Field, "key" | "label" | "type" | "options">;

const cell = "px-4 py-3 align-top whitespace-nowrap";

export function EntryTable({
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
  const removable = editable && rows.length > 1;
  return (
    <div className="overflow-hidden rounded-[var(--radius-md)] border border-line">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-surface">
            <tr className="text-left text-xs text-ink-3">
              {fields.map((f) => (
                <th key={f.key} className={`${cell} font-medium`}>
                  {f.label}
                </th>
              ))}
              {removable && <th className={cell} aria-label="Remove" />}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, n) => (
              <tr key={n} className="border-t border-line">
                {fields.map((f) => (
                  <td key={f.key} className={`${cell} min-w-28 text-ink`}>
                    <Value field={f} value={row[f.key]} editable={editable} onChange={(v) => onChange(rows.map((r, i) => (i === n ? { ...r, [f.key]: v } : r)))} />
                  </td>
                ))}
                {removable && (
                  <td className={cell}>
                    <button
                      type="button"
                      onClick={() => onChange(rows.filter((_, i) => i !== n))}
                      aria-label="Remove this row"
                      className="-m-1 flex h-6 w-6 items-center justify-center rounded-full text-ink-3 transition hover:bg-surface hover:text-ink"
                    >
                      <HugeiconsIcon icon={Cancel01Icon} size={12} strokeWidth={2} />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** A value as the table shows it; tapped (when editable) it becomes its input until it loses focus. */
function Value({ field, value, editable, onChange }: { field: Column; value: unknown; editable: boolean; onChange: (v: unknown) => void }) {
  const [editing, setEditing] = useState(false);
  const text = formatValue(value, field);
  if (!editable) return <>{text}</>;
  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        aria-label={`${field.label}: ${text || "empty"}`}
        className="-mx-2 -my-1 min-w-12 rounded-[var(--radius-sm)] px-2 py-1 text-left transition hover:bg-surface"
      >
        {text || <span className="text-ink-3">–</span>}
      </button>
    );
  }
  const input = "-mx-2 -my-1 w-full min-w-24 rounded-[var(--radius-sm)] bg-surface px-2 py-1 text-ink outline-none";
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
        <option value="">–</option>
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
