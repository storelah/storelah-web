"use client";

import { Chip, cx } from "@/components/ui";
import { EntryFields } from "@/components/EntryFields";
import { HeldConfirm } from "@/components/HeldConfirm";
import { placeName } from "@/lib/held-reason";
import { rowName } from "@storelah/shared/capture/held-places";
import type { CaptureResponse } from "@storelah/shared/domain/dto";
import { NOTIFICATION_STATUS } from "@storelah/shared/logs/notification";

// The wire shape lives in the shared package (the Expo app reads the same JSON); re-exported for the web importers.
export type { CaptureResponse };

/** Each status in words, the words its Notifications row uses (NOTIFICATION_STATUS, shared with the Expo app). */
const STATUS: Record<string, { text: string; tone: "ok" | "warn" | "neutral" }> = {
  processing: { text: NOTIFICATION_STATUS.working, tone: "neutral" },
  saved: { text: "Saved automatically", tone: "ok" },
  needs_confirmation: { text: NOTIFICATION_STATUS.choose, tone: "warn" },
  confirmed: { text: NOTIFICATION_STATUS.saved, tone: "ok" },
  discarded: { text: NOTIFICATION_STATUS.discarded, tone: "neutral" },
  failed: { text: NOTIFICATION_STATUS.failed, tone: "neutral" },
};

/**
 * A capture's outcome: what was saved, or why not. A held one (needs_confirmation) is the one-tap picker (HeldConfirm:
 * "Which app is this for?", or the voice agent's question about a missing detail). `embedded` drops the card's own
 * surface and close button (the Notifications entry card).
 */
export function CaptureResult({ result, onChange, onClose, embedded }: { result: CaptureResponse; onChange: (r: CaptureResponse) => void; onClose?: () => void; embedded?: boolean }) {
  const { capture } = result;
  const collection = result.collection;
  const status = STATUS[capture.status] ?? STATUS.failed;
  // A discarded capture keeps the reason it was held for, which no longer applies: only a failure's reason is said.
  const reason = capture.status === "discarded" ? null : capture.error;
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
      {reason && <p className="mt-1 text-sm text-ink-2">{reason}</p>}
      {collection && capture.status !== "failed" && (
        <div className="mt-4">
          <EntryFields fields={collection.fields} rows={capture.entries ?? []} editable={false} onChange={() => {}} />
        </div>
      )}
    </div>
  );
}

/** What to call a saved row: its first text value, else its first filled value (shared with the Expo app). */
export { rowName };
