"use client";

import { useState } from "react";
import { Button, Chip, cx } from "@/components/ui";
import { Distribution, tableChoices } from "@/components/Distribution";
import type { Capture, Field } from "@/lib/db/schema";
import type { CaptureStep, StageDetail } from "@/lib/audio/capture-stage";

export type CaptureResponse = {
  capture: Capture;
  /** The step a "processing" capture is on now (captures.stage), null before the first step and once it is final. */
  stage?: CaptureStep | null;
  /** What that step names (the table and app it is filing in or saving to), when it names one. */
  stageDetail?: StageDetail | null;
  collection?: { id: string; key: string; label: string; appSlug: string; appName: string; fields: Field[] };
  /** For a held capture: collectionId -> fields of each suggested table (GET /api/captures/:id). */
  suggestionFields?: Record<string, Field[]>;
};

/** A table the pipeline offered for a held capture (`decision.suggestions`, best first; see src/lib/ai/pipeline.ts). */
type Suggestion = { collectionId: string; label: string; appName: string; probability: number; entries: Record<string, unknown>[] };

const suggestionsOf = (c: Capture): Suggestion[] => ((c.decision as { suggestions?: Suggestion[] }).suggestions ?? []).slice(0, 2);

const STATUS: Record<string, { text: string; tone: "ok" | "warn" | "neutral" }> = {
  processing: { text: "Working on it", tone: "neutral" },
  saved: { text: "Saved automatically", tone: "ok" },
  needs_confirmation: { text: "Please confirm", tone: "warn" },
  confirmed: { text: "Saved", tone: "ok" },
  discarded: { text: "Discarded", tone: "neutral" },
  failed: { text: "Not saved", tone: "neutral" },
};

/**
 * A capture's outcome, and for a held one (needs_confirmation) the confirm card: its rows, editable, with Save and
 * Discard. When the pipeline was unsure between tables it offers up to two (`decision.suggestions`); the first is
 * pre-selected (it is the capture's own collection and rows), and one tap switches to the second, whose rows are the
 * entry as it would be saved there. `embedded` drops the card's own surface and close button (the Logs entry card).
 */
export function CaptureResult({ result, onChange, onClose, embedded }: { result: CaptureResponse; onChange: (r: CaptureResponse) => void; onClose?: () => void; embedded?: boolean }) {
  const { capture } = result;
  const suggestions = suggestionsOf(capture);
  const [picked, setPicked] = useState(0);
  const [edit, setEdit] = useState<Record<string, unknown>[]>(capture.entries ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const status = STATUS[capture.status] ?? STATUS.failed;
  const choice = picked > 0 ? suggestions[picked] : undefined;
  // The first suggestion is the capture's own collection; another one brings its own fields from suggestionFields.
  const collection = choice
    ? { id: choice.collectionId, key: "", label: choice.label, appSlug: "", appName: choice.appName, fields: result.suggestionFields?.[choice.collectionId] ?? [] }
    : result.collection;

  function pick(i: number) {
    if (i === picked) return;
    setPicked(i);
    setError(null);
    setEdit(i === 0 ? (capture.entries ?? []) : suggestions[i].entries);
  }

  async function decide(action: "confirm" | "discard") {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/captures/${capture.id}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, entries: edit, ...(suggestions.length > 0 ? { collectionId: suggestions[picked].collectionId } : {}) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? (json.errors ?? []).join("; ") ?? "failed");
      onChange({
        ...result,
        collection: action === "confirm" && collection ? collection : result.collection,
        capture: {
          ...capture,
          status: action === "confirm" ? "confirmed" : "discarded",
          entries: action === "confirm" ? edit : capture.entries,
          collectionId: action === "confirm" && collection ? collection.id : capture.collectionId,
        },
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const editable = capture.status === "needs_confirmation";
  const close = embedded || !onClose ? null : (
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
      <div className={cx("flex items-start justify-between gap-4", !embedded && "surface p-6")}>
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

  // A held entry reads like the Logs details around it: the "Which app" distribution (tap an app to pick it) and where
  // it would be saved, in the same greys, no badge. The header (what was heard, "Needs confirming") is the sheet's.
  const choices = tableChoices(suggestions.map((sg) => ({ collectionId: sg.collectionId, app: sg.appName, table: sg.label, p: sg.probability })));
  return (
    <div className={cx(!embedded && "surface p-6")}>
      {editable ? (
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-4">
            {suggestions.length > 1 && (
              <Distribution
                title="Which app"
                probabilities={choices.probabilities}
                chosen={choices.label(suggestions[picked]?.collectionId)}
                disabled={busy}
                onPick={(label) => {
                  const i = suggestions.findIndex((sg) => sg.collectionId === choices.idOf(label));
                  if (i >= 0) pick(i);
                }}
              />
            )}
            {collection && (
              <p className="text-xs text-ink-3">
                Saving to {collection.appName} › <span className="text-ink-2">{collection.label}</span>
              </p>
            )}
          </div>
          {close}
        </div>
      ) : (
        <>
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
          {capture.error && <p className="mt-1 text-sm text-ink-2">{capture.error}</p>}
        </>
      )}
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

/** One entry's values as a form: a select for choices and yes/no, a typed input otherwise. Also the held-capture drawer's. */
export function EntryFields({
  fields,
  value,
  editable,
  onChange,
}: {
  fields: Pick<Field, "key" | "label" | "type" | "options">[];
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
