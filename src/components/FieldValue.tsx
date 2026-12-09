"use client";

/**
 * One stored value as text, the way the app's tables and entry lists show it (formatValue), except a place: its words
 * with a small map pin, linked to Google Maps (the coordinates when the device gave them, else the words as a search).
 * The link stops the click there, so a row that opens or selects on click does not also react.
 */
import { HugeiconsIcon } from "@hugeicons/react";
import { Location01Icon } from "@hugeicons/core-free-icons";
import { asLocation, mapsUrl } from "@storelah/shared/location";
import { notePlain } from "@storelah/shared/notes/rich";
import { isNoteField } from "@storelah/shared/registry/fields";
import { cx } from "@/components/ui";
import type { Field } from "@/lib/db/schema";
import { formatValue } from "@/lib/format";

export function FieldValue({
  field,
  value,
  empty = null,
}: {
  field: Pick<Field, "type" | "options"> & Partial<Pick<Field, "key" | "label">>;
  value: unknown;
  empty?: React.ReactNode;
}) {
  if (field.type === "location") return <LocationLink value={value} empty={empty} />;
  // A note's plain words (round 97): its marks are the phone's formatting, never shown as ** on the web.
  const text = isNoteField(field) ? notePlain(typeof value === "string" ? value : "") : formatValue(value, field);
  return text ? <>{text}</> : <>{empty}</>;
}

export function LocationLink({ value, empty = null, className }: { value: unknown; empty?: React.ReactNode; className?: string }) {
  const loc = asLocation(value);
  const href = mapsUrl(loc);
  if (!loc || !href) return <>{empty}</>;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      title="Open in Google Maps"
      className={cx("inline-flex max-w-full items-start gap-1 text-ink underline decoration-line underline-offset-2 transition hover:decoration-ink-3", className)}
    >
      <HugeiconsIcon icon={Location01Icon} size={14} strokeWidth={1.8} className="mt-[3px] shrink-0 text-ink-3" aria-hidden />
      <span className="min-w-0 break-words">{loc.label}</span>
    </a>
  );
}
