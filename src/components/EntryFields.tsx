"use client";

/**
 * An entry waiting to be saved, or one already saved, as a two-column table: one row per column, its name in grey on a
 * grey key column and the value in ink on white beside it, so a phone never scrolls sideways and a long value wraps
 * instead of hiding. Values read through formatValue, as in the app's tables; an empty one reads "Empty" in grey
 * italics. A tap on a value edits it in place when `editable`. Used under a held entry's "What will be saved"
 * (HeldConfirm; one list per entry, each removable when there are several), the voice session's sheet, and read-only
 * under a saved entry's "View saved data" (Notifications, and an app's Recordings, the same list). The app's own
 * tables (My data) stay tables.
 */
import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { cx } from "@/components/ui";
import { FieldValue } from "@/components/FieldValue";
import { LocationInput } from "@/components/LocationInput";
import type { Field } from "@/lib/db/schema";
import { APP_TZ, formatValue } from "@/lib/format";
import { localIso, zonedInstant } from "@/lib/ingest/clock";
import { notePlain } from "@storelah/shared/notes/rich";
import { isNoteField, MAX_FIELD_TEXT } from "@storelah/shared/registry/fields";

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
  // A note shows its plain words, a line each (round 97); its input still edits the text as stored, marks and all.
  const text = isNoteField(field) ? notePlain(typeof value === "string" ? value : "", true).trim() : formatValue(value, field);
  if (!editable) return <FieldValue field={field} value={value} empty={<em className="text-ink-3">Empty</em>} />;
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
  return (
    <FieldInput
      field={field}
      value={value}
      autoFocus
      className="-mx-2 -my-1 block w-[calc(100%+1rem)] rounded-[var(--radius-sm)] bg-surface px-2 py-1 text-ink outline-none"
      onChange={onChange}
      onDone={() => setEditing(false)}
    />
  );
}

/**
 * The input for one value, by its column's type: a choice list for a select or a yes/no (its empty option "Empty"), a
 * decimal number for a number or an amount, a date, a date and time (in the app's time zone: the value is an ISO
 * instant, the input its wall-clock time in APP_TZ), a place (its words, or "Use current location"), else text. Empty reads as null. `onDone` (when set) runs once a
 * choice is picked, on blur and on Enter: the list above uses it to fold the input back into its value. Also the held
 * entry's missing details (HeldConfirm).
 */
export function FieldInput({
  field,
  value,
  onChange,
  onDone,
  autoFocus,
  className,
}: {
  field: Pick<Field, "type" | "options">;
  value: unknown;
  onChange: (v: unknown) => void;
  onDone?: () => void;
  autoFocus?: boolean;
  className?: string;
}) {
  if (field.type === "location") {
    return <LocationInput value={value} onChange={onChange} onDone={onDone} autoFocus={autoFocus} className={className} />;
  }
  if (field.type === "select" || field.type === "boolean") {
    const choices = field.type === "boolean" ? [{ value: "true", label: "Yes" }, { value: "false", label: "No" }] : (field.options.choices ?? []);
    return (
      <select
        autoFocus={autoFocus}
        className={cx(className, "appearance-none")}
        value={value == null ? "" : String(value)}
        onBlur={onDone}
        onChange={(e) => {
          onChange(e.target.value === "" ? null : field.type === "boolean" ? e.target.value === "true" : e.target.value);
          onDone?.();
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
  const numeric = field.type === "number" || field.type === "currency";
  const datetime = field.type === "datetime";
  return (
    <input
      autoFocus={autoFocus}
      className={className}
      type={numeric ? "number" : field.type === "date" ? "date" : datetime ? "datetime-local" : "text"}
      step="any"
      maxLength={field.type === "text" ? MAX_FIELD_TEXT : undefined}
      inputMode={numeric ? "decimal" : undefined}
      value={value == null ? "" : datetime ? localInput(value) : String(value)}
      onChange={(e) => {
        const v = e.target.value;
        onChange(v === "" ? null : datetime ? zonedInstant(APP_TZ, v) : v);
      }}
      onBlur={onDone}
      onKeyDown={onDone && ((e) => e.key === "Enter" && e.currentTarget.blur())}
    />
  );
}

/** A stored date-time as a datetime-local input's value ("YYYY-MM-DDTHH:mm" in APP_TZ); "" when it is not a date. */
function localInput(value: unknown): string {
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? "" : localIso(APP_TZ, d).slice(0, 16);
}
