"use client";

/**
 * The input for a place (a `location` field): its words, typed, plus "Use current location", which asks the browser
 * for where it is (navigator.geolocation, the browser's own permission prompt) and keeps the coordinates. There is no
 * geocoding service on the web, so a place found this way reads as its coordinates ("3.17890, 101.70360") unless words
 * were typed first. Typing new words after that drops the coordinates: they belonged to the old place. The text shown is
 * the draft as typed (PlaceDraft), trimmed only when the entry is checked and saved.
 */
import { useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { GpsSignal01Icon } from "@hugeicons/core-free-icons";
import { asLocation, deviceLocation, isUnnamedHere, placeDraft, syncPlaceDraft, typePlace } from "@storelah/shared/location";
import { cx } from "@/components/ui";
import { browserPosition } from "@/lib/audio/device-location";

export function LocationInput({
  value,
  onChange,
  onDone,
  autoFocus,
  className,
  placeholder,
}: {
  value: unknown;
  onChange: (v: unknown) => void;
  onDone?: () => void;
  autoFocus?: boolean;
  className?: string;
  placeholder?: string;
}) {
  const loc = asLocation(value);
  // The typed text, kept apart from the (trimmed) value so a space between words stays while typing.
  const [kept, setDraft] = useState(() => placeDraft(value));
  const draft = syncPlaceDraft(kept, value);
  if (draft !== kept) setDraft(draft);
  const [state, setState] = useState<"idle" | "busy" | "denied">("idle");
  /** Bumped by each request and by Clear: a position that arrives after either is dropped. */
  const request = useRef(0);

  async function useHere() {
    const mine = ++request.current;
    setState("busy");
    const pos = await browserPosition();
    // Typed over or cleared meanwhile: what the person did since wins.
    if (mine !== request.current) {
      setState("idle");
      return;
    }
    if (!pos) {
      setState("denied");
      return;
    }
    setState("idle");
    // Words typed for a place with no coordinates name it; they are the person's own (said), like the server's fillLocation.
    const typed = loc?.label && loc.lat === undefined ? loc.label : null;
    const place = { ...deviceLocation(pos), ...(typed ? { label: typed, said: true } : {}) };
    setDraft(placeDraft(place));
    onChange(place);
    onDone?.();
  }

  return (
    <div className="space-y-1.5">
      <input
        autoFocus={autoFocus}
        className={className}
        type="text"
        // A place with no name shows no coordinates to edit: the box is empty and says it is the current location.
        placeholder={isUnnamedHere(value) ? "Current location (add a name)" : (placeholder ?? "Where, e.g. KLCC Park")}
        value={draft.text}
        onChange={(e) => {
          request.current += 1; // a position still on its way would overwrite this
          const next = typePlace(e.target.value);
          setDraft(next);
          onChange(next.stored);
        }}
        onBlur={(e) => {
          // Leaving for the button keeps the input open until the place arrives.
          if ((e.relatedTarget as HTMLElement | null)?.dataset.locate) return;
          onDone?.();
        }}
        onKeyDown={onDone && ((e) => e.key === "Enter" && e.currentTarget.blur())}
      />
      <button
        type="button"
        data-locate="1"
        onClick={useHere}
        disabled={state === "busy"}
        className={cx("inline-flex items-center gap-1.5 text-xs text-ink-2 transition hover:text-ink disabled:opacity-60")}
      >
        <HugeiconsIcon icon={GpsSignal01Icon} size={13} strokeWidth={1.8} aria-hidden />
        {state === "busy" ? "Finding you…" : loc?.lat !== undefined ? "Update to current location" : "Use current location"}
      </button>
      {isUnnamedHere(value) && (
        <button
          type="button"
          data-locate="1"
          disabled={state === "busy"}
          onClick={() => {
            request.current += 1;
            setDraft(placeDraft(null));
            onChange(null);
            onDone?.();
          }}
          className="ml-3 inline-flex items-center gap-1 text-xs text-ink-3 transition hover:text-ink"
        >
          × Clear
        </button>
      )}
      {state === "denied" && <p className="text-xs text-ink-3">Location is off for this site. Type the place instead.</p>}
    </div>
  );
}
