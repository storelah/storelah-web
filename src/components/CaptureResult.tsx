"use client";

import { Chip, cx } from "@/components/ui";
import { EntryFields } from "@/components/EntryFields";
import { HeldConfirm } from "@/components/HeldConfirm";
import { placeName, type HeldPlaceOption } from "@/lib/held-reason";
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
  /** For a held capture: every table of the person's apps, to save it into any of them. */
  places?: HeldPlaceOption[];
};

const STATUS: Record<string, { text: string; tone: "ok" | "warn" | "neutral" }> = {
  processing: { text: "Working on it", tone: "neutral" },
  saved: { text: "Saved automatically", tone: "ok" },
  needs_confirmation: { text: "Please confirm", tone: "warn" },
  confirmed: { text: "Saved", tone: "ok" },
  discarded: { text: "Discarded", tone: "neutral" },
  failed: { text: "Not saved", tone: "neutral" },
};

/**
 * A capture's outcome: what was saved, or why not. A held one (needs_confirmation) is the one-tap picker (HeldConfirm:
 * "Which app is this for?", or the voice agent's question about a missing detail). `embedded` drops the card's own
 * surface and close button (the Logs entry card).
 */
export function CaptureResult({ result, onChange, onClose, embedded }: { result: CaptureResponse; onChange: (r: CaptureResponse) => void; onClose?: () => void; embedded?: boolean }) {
  const { capture } = result;
  const collection = result.collection;
  const status = STATUS[capture.status] ?? STATUS.failed;
  const close = embedded || !onClose ? null : (
    <button
      onClick={onClose}
      className="flex h-8 w-8 items-center justify-center rounded-full text-ink-3 transition hover:bg-surface hover:text-ink"
      aria-label="Close"
    >
      ×
    </button>
  );

  if (capture.status === "needs_confirmation") {
    return (
      <div className={cx(!embedded && "surface p-6")}>
        <HeldConfirm result={result} onChange={onChange} />
      </div>
    );
  }

  if (capture.status === "saved" || capture.status === "confirmed") {
    const names = (capture.entries ?? []).map((e) => rowName(collection?.fields ?? [], e));
    return (
      <div className={cx("flex items-start justify-between gap-4", !embedded && "surface p-6")}>
        <div className="space-y-2">
          <p className="text-base tracking-tight text-ink">
            {names.length} {names.length === 1 ? "entry" : "entries"} saved{collection ? ` to ${placeName(collection.appName, collection.label)}` : ""}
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
    <div className={cx(!embedded && "surface p-6")}>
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
      {collection && capture.status !== "failed" && (
        <div className="mt-4">
          <EntryFields fields={collection.fields} rows={capture.entries ?? []} editable={false} onChange={() => {}} />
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
