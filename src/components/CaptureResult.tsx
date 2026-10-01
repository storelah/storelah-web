"use client";

import { useState } from "react";
import { Button, Chip } from "@/components/ui";
import type { Capture, Field } from "@/lib/db/schema";

export type CaptureResponse = {
  capture: Capture;
  collection?: { id: string; key: string; label: string; appSlug: string; appName: string; fields: Field[] };
};

const STATUS: Record<string, { text: string; tone: "ok" | "warn" | "neutral" }> = {
  saved: { text: "Saved automatically", tone: "ok" },
  needs_confirmation: { text: "Please confirm", tone: "warn" },
  confirmed: { text: "Saved", tone: "ok" },
  discarded: { text: "Discarded", tone: "neutral" },
  failed: { text: "Not saved", tone: "neutral" },
};

export function CaptureResult({ result, onChange, onClose }: { result: CaptureResponse; onChange: (r: CaptureResponse) => void; onClose: () => void }) {
  const { capture, collection } = result;
  const [edit, setEdit] = useState<Record<string, unknown>[]>(capture.entries ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const status = STATUS[capture.status];

  async function decide(action: "confirm" | "discard") {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/captures/${capture.id}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, entries: edit }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? (json.errors ?? []).join("; ") ?? "failed");
      onChange({ ...result, capture: { ...capture, status: action === "confirm" ? "confirmed" : "discarded", entries: action === "confirm" ? edit : capture.entries } });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const editable = capture.status === "needs_confirmation";
  const close = (
    <button
      onClick={onClose}
      className="flex h-8 w-8 items-center justify-center rounded-full text-ink-3 transition hover:bg-surface hover:text-ink"
      aria-label="Close"
    >
      ×
    </button>
  );

  if (capture.status === "saved" || capture.status === "confirmed") {
    const names = (capture.entries ?? []).map((e) => rowName(collection?.fields ?? [], e));
    return (
      <div className="surface flex items-start justify-between gap-4 p-6">
        <div className="space-y-2">
          <p className="text-base tracking-tight text-ink">
            {names.length} {names.length === 1 ? "entry" : "entries"} saved
          </p>
          <ul className="space-y-1 text-sm text-ink-2">
            {names.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </div>
        {close}
      </div>
    );
  }

  return (
    <div className="surface p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Chip tone={status.tone}>{status.text}</Chip>
          {collection && (
            <span className="text-sm text-ink-2">
              → {collection.appName} › <span className="text-ink">{collection.label}</span>
            </span>
          )}
        </div>
        {close}
      </div>
      <p className="mt-3 text-sm text-ink-2">
        Heard: <span className="text-ink">“{capture.transcript}”</span>
      </p>
      {capture.error && <p className="mt-1 text-sm text-warn">{capture.error}</p>}
      {collection && capture.status !== "failed" && (
        <div className="mt-5 space-y-6">
          {edit.map((row, n) => (
            <div key={n} className="space-y-3">
              {edit.length > 1 && (
                <div className="flex items-center justify-between">
                  <p className="text-sm text-ink-2">Row {n + 1}</p>
                  {editable && (
                    <Button size="sm" variant="ghost" onClick={() => setEdit(edit.filter((_, i) => i !== n))}>
                      Remove
                    </Button>
                  )}
                </div>
              )}
              <EntryFields fields={collection.fields} value={row} editable={editable} onChange={(next) => setEdit(edit.map((r, i) => (i === n ? next : r)))} />
            </div>
          ))}
        </div>
      )}
      {error && <p className="mt-3 text-sm text-bad">{error}</p>}
      {editable && (
        <div className="mt-4 flex gap-2">
          <Button onClick={() => decide("confirm")} disabled={busy}>
            Save
          </Button>
          <Button variant="secondary" onClick={() => decide("discard")} disabled={busy}>
            Discard
          </Button>
        </div>
      )}
    </div>
  );
}

function EntryFields({
  fields,
  value,
  editable,
  onChange,
}: {
  fields: Field[];
  value: Record<string, unknown>;
  editable: boolean;
  onChange: (v: Record<string, unknown>) => void;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {fields.map((f) => {
        const v = value[f.key];
        return (
          <div key={f.key}>
            <label className="label">{f.label}</label>
            {f.type === "select" ? (
              <select className="input" disabled={!editable} value={String(v ?? "")} onChange={(e) => onChange({ ...value, [f.key]: e.target.value })}>
                <option value="">Choose…</option>
                {(f.options.choices ?? []).map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            ) : f.type === "boolean" ? (
              <select
                className="input"
                disabled={!editable}
                value={v == null ? "" : String(v)}
                onChange={(e) => onChange({ ...value, [f.key]: e.target.value === "true" })}
              >
                <option value="">Choose…</option>
                <option value="true">Yes</option>
                <option value="false">No</option>
              </select>
            ) : (
              <input
                className="input"
                readOnly={!editable}
                type={f.type === "number" || f.type === "currency" ? "number" : f.type === "date" ? "date" : "text"}
                step="any"
                value={v == null ? "" : String(v)}
                onChange={(e) => onChange({ ...value, [f.key]: e.target.value })}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

/** What to call a saved row: its first text value, else its first filled value. */
export function rowName(fields: Field[], data: Record<string, unknown>) {
  const text = fields.find((f) => f.type === "text" && data[f.key] != null && data[f.key] !== "");
  const any = text ?? fields.find((f) => data[f.key] != null && data[f.key] !== "");
  return any ? String(data[any.key]) : "Entry";
}
