"use client";

import { useState } from "react";
import { Button, Chip, cx } from "@/components/ui";
import { AppIcon } from "@/components/AppIcon";
import { EntryFields } from "@/components/EntryFields";
import { appIconOf } from "@/lib/app-icons";
import { heldPlaces, heldReason, placeName } from "@/lib/held-reason";
import type { Capture, Field } from "@/lib/db/schema";
import type { CaptureStep, StageDetail } from "@/lib/audio/capture-stage";

export type CaptureResponse = {
  capture: Capture;
  /** The step a "processing" capture is on now (captures.stage), null before the first step and once it is final. */
  stage?: CaptureStep | null;
  /** What that step names (the table and app it is filing in or saving to), when it names one. */
  stageDetail?: StageDetail | null;
  collection?: { id: string; key: string; label: string; appSlug: string; appName: string; appIcon?: string | null; appIconColor?: string | null; fields: Field[] };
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
 * A capture's outcome, and for a held one (needs_confirmation) the confirm card: its rows as a details list (EntryFields:
 * column name, then value), editable, with Save and Discard. When the pipeline was unsure between tables it offers up to two (`decision.suggestions`); the first is
 * pre-selected (it is the capture's own collection and rows), and one tap switches to the second, whose rows are the
 * entry as it would be saved there. `embedded` drops the card's own surface and close button (the Logs entry card).
 * `sheet` lays it out for a bottom sheet whose header is the sheet's own (HeldCaptureDrawer): it fills the sheet's
 * remaining height, the choices and fields scroll, and Save / Discard stay pinned at the foot above the home indicator.
 *
 * A held entry leads with why it is held, in one plain line (heldReason: "Not sure which app this belongs to", "Some
 * details are missing: Amount"), then where it would go: "Which app should this go to?" over the choices, or "Saving
 * to" with the app's icon and "App › Table" when there is one place. `reason={false}` leaves the line to a header that
 * shows it itself (HeldCaptureDrawer, under its heading).
 */
export function CaptureResult({
  result,
  onChange,
  onClose,
  embedded,
  sheet,
  reason = true,
}: {
  result: CaptureResponse;
  onChange: (r: CaptureResponse) => void;
  onClose?: () => void;
  embedded?: boolean;
  sheet?: boolean;
  reason?: boolean;
}) {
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

  // A held entry reads like the Logs details around it: why it is held, then where it would be saved, in the same
  // greys, no badge. When the pipeline offered more than one table, each is a plain choice to tap ("Spending ›
  // Expenses"), with no percentages: the model's split read as a misleading progress bar. The header (what was heard)
  // is the sheet's. One choice per place: suggestions can repeat an "App › Table" name (the same table offered twice).
  const distinct = heldPlaces(capture);
  const places = distinct.map((p) => {
    const i = suggestions.findIndex((sg) => sg.appName === p.appName && sg.label === p.label);
    return { sg: suggestions[i], i };
  });
  const why = editable && reason ? heldReason(capture, result.collection?.fields).line : null;
  const choose = editable && places.length > 1 && (
    <div className="space-y-2">
      <p className="text-xs text-ink-3">Which app should this go to?</p>
      <div className="flex flex-wrap gap-2">
        {places.map(({ sg, i }) => (
          <button
            key={sg.collectionId}
            type="button"
            disabled={busy}
            aria-pressed={i === picked}
            onClick={() => pick(i)}
            className={cx(
              "rounded-[var(--radius-pill)] px-3.5 py-1.5 text-sm transition outline-none focus-visible:ring-4 focus-visible:ring-surface-2 disabled:opacity-60",
              i === picked ? "bg-ink text-bg" : "bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink",
            )}
          >
            {placeName(sg.appName, sg.label)}
          </button>
        ))}
      </div>
    </div>
  );
  // One place (or none recorded, as on an agent's open question): where Save puts it, said outright.
  const where = editable && places.length <= 1 && (
    <div className="space-y-2">
      <p className="text-xs text-ink-3">Saving to</p>
      {collection ? (
        <p className="flex items-center gap-2 text-sm text-ink">
          <AppIcon icon={appIconOf({ slug: collection.appSlug, name: collection.appName, icon: collection.appIcon, iconColor: collection.appIconColor }).icon} size={24} />
          <span className="min-w-0">{placeName(collection.appName, collection.label)}</span>
        </p>
      ) : (
        <p className="text-sm text-ink-3">No app picked yet</p>
      )}
    </div>
  );
  return (
    <div className={cx(!embedded && "surface p-6", sheet && "flex min-h-0 flex-1 flex-col")}>
      {/* In a sheet this is the part that scrolls (Vaul drags the sheet only once it is scrolled back to the top). */}
      <div className={cx("space-y-5", sheet && "min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-1 pb-4")}>
        {editable ? (
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-4">
              {why && <p className="text-sm text-ink-2">{why}</p>}
              {choose || where}
            </div>
            {close}
          </div>
        ) : (
          <div>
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
          </div>
        )}
        {collection && capture.status !== "failed" && <EntryFields fields={collection.fields} rows={edit} editable={editable} onChange={setEdit} />}
      </div>
      {editable && (
        <div className={cx(sheet ? "shrink-0 px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]" : "mt-4")}>
          {error && <p className="mb-3 text-sm text-bad">{error}</p>}
          <div className="flex gap-2">
            <Button className={cx(sheet && "flex-1")} onClick={() => decide("confirm")} disabled={busy}>
              Save
            </Button>
            <Button className={cx(sheet && "flex-1")} variant="secondary" onClick={() => decide("discard")} disabled={busy}>
              Discard
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** What to call a saved row: its first text value, else its first filled value. */
export function rowName(fields: Field[], data: Record<string, unknown>) {
  const text = fields.find((f) => f.type === "text" && data[f.key] != null && data[f.key] !== "");
  const any = text ?? fields.find((f) => data[f.key] != null && data[f.key] !== "");
  return any ? String(data[any.key]) : "Entry";
}
