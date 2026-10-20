"use client";

/**
 * A held entry, settled in one tap. An entry is held almost always because we were not sure which app it belongs to,
 * never because its values are in doubt, so the card asks that and nothing else: "Which app is this for?" over the
 * places offered (heldPlaces: the pipeline's suggestions or the tables the voice agent asked between, most likely
 * first, no percentages), then "Another app…", which opens every app of the person's (and its tables when it has
 * several). A tap on a place saves the entry there at once (POST /api/captures/:id; the server builds or extracts the
 * rows for a table it was not built for). What would be saved is folded away under "What will be saved", still
 * editable, for the first place (or the one picked there); its edits go with that place when it is tapped.
 *
 * A known table waiting on a detail (heldMissing: the voice agent's question, or an entry routed to a table whose
 * values could not be filled in) asks its question instead ("How much was it?", "What should be saved?") with only
 * those inputs, Save, and a small "Saving to" line naming the app.
 *
 * Used by the record button's sheet (HeldCaptureDrawer: `sheet`, `title` its Drawer.Title, `heard`, `aside` the voice
 * button) and the Notifications entry (through CaptureResult, without the heading's "You said": the row shows it). In a sheet the
 * heading stays at the top and Discard (with Save) at the foot while the middle scrolls.
 */
import { useRef, useState, type ElementType, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon, ArrowRight01Icon, Loading03Icon } from "@hugeicons/core-free-icons";
import { EntryFields, FieldInput } from "@/components/EntryFields";
import type { CaptureResponse } from "@/components/CaptureResult";
import { Button, Disclosure, cx } from "@/components/ui";
import { heldMissing, placeName } from "@/lib/held-reason";
import { attachBrowserLocation, skipLocate } from "@/lib/audio/device-location";
import { capturedAt, touchesPlace } from "@storelah/shared/location";
import { confirmBody, DISCARD_BODY, HELD_FAILED, offeredPlaces, otherPlaces, placeFields, type PickPlace, type Rows } from "@storelah/shared/capture/held-places";
import type { Field } from "@/lib/db/schema";
import { entryErrorText } from "@storelah/shared/registry/record-errors";

/** A place as the picker draws it (offeredPlaces, shared with the Expo app's held sheet). */
type Place = PickPlace;

export function HeldConfirm({
  result,
  onChange,
  heard,
  kind = "voice",
  title: Title = "p",
  aside,
  notice,
  sheet,
}: {
  result: CaptureResponse;
  onChange: (r: CaptureResponse) => void;
  /** What was said or typed, shown under the heading. */
  heard?: string;
  kind?: "voice" | "text";
  /** What renders the heading (Drawer.Title in a sheet). */
  title?: ElementType;
  /** Beside the heading: the drawer's voice button. */
  aside?: ReactNode;
  /** A line under the heading ("Voice is unavailable…"). */
  notice?: ReactNode;
  sheet?: boolean;
}) {
  const { capture } = result;
  const offered: Place[] = offeredPlaces(result);
  const fieldsOf = (id: string): Field[] => placeFields(result, id);
  const missing = result.collection ? heldMissing(capture, result.collection.fields) : null;

  /** The rows as edited here, per table; a table not edited saves what was built for it. */
  const [edits, setEdits] = useState<Record<string, Rows>>({});
  /** Tables whose place the person set, changed or cleared here: theirs, never filled in from the browser after saving. */
  const placeTouched = useRef(new Set<string>());
  function editRows(collectionId: string, fields: readonly Pick<Field, "key" | "type">[], before: Rows, next: Rows) {
    if (touchesPlace(fields, before, next)) placeTouched.current.add(collectionId);
    setEdits((cur) => ({ ...cur, [collectionId]: next }));
  }
  const previewable = offered.filter((p) => p.rows?.length && fieldsOf(p.collectionId).length);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const preview = previewable.find((p) => p.collectionId === previewId) ?? previewable[0];
  const [showFields, setShowFields] = useState(false);
  // Nothing offered (an open question): every app is shown straight away.
  const [more, setMore] = useState(offered.length === 0);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rowsOf = (p: Pick<Place, "collectionId" | "rows">): Rows => edits[p.collectionId] ?? p.rows ?? [];
  /** One request at a time, set before the re-render that disables the rows: a quick second tap is ignored. */
  const inFlight = useRef(false);

  async function post(body: Record<string, unknown>, busy: string) {
    if (inFlight.current) return null;
    inFlight.current = true;
    setSaving(busy);
    setError(null);
    const res = await fetch(`/api/captures/${capture.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const json = res ? ((await res.json().catch(() => null)) as { error?: string; errors?: string[]; collectionId?: string; entries?: Rows; fields?: Field[] } | null) : null;
    if (res?.ok && json) return json;
    // Saved or discarded elsewhere meanwhile (another tab, the voice agent): show how it ended instead of the error.
    const now = await fetch(`/api/captures/${capture.id}`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<CaptureResponse>) : null))
      .catch(() => null);
    inFlight.current = false;
    setSaving(null);
    if (now && now.capture.status !== "needs_confirmation") onChange(now);
    // The server's reason when it gave one (a full table); with no answer, what to do about it, as the Expo app says it.
    // (The record check's words, "/amount must be >= 0", are said as which column and how to fix it.)
    else setError(json?.error || (json?.errors?.length ? entryErrorText(fieldsOf(busy), json.errors) : null) || (busy === "discard" ? HELD_FAILED.discard : HELD_FAILED.confirm));
    return null;
  }

  /** One tap: saved into that table. The rows edited here go with it; else the server uses or builds its own. */
  async function saveTo(place: Place) {
    // Only a place touched in the table it is saved to is the person's; one touched in another table changes nothing.
    const placeSet = placeTouched.current.has(place.collectionId);
    if (placeSet) skipLocate(capture.id);
    const json = await post(confirmBody(place.collectionId, edits[place.collectionId], { placeSet }), place.collectionId);
    if (!json) return;
    const saved: CaptureResponse = {
      ...result,
      // The table's fields from the server: a table picked from "Another app…" has none here.
      collection: { id: place.collectionId, key: "", label: place.label, appSlug: place.appSlug, appName: place.appName, appIcon: place.appIcon, appIconColor: place.appIconColor, fields: json.fields ?? fieldsOf(place.collectionId) },
      capture: { ...capture, status: "confirmed", collectionId: place.collectionId, entries: json.entries ?? rowsOf(place) },
    };
    onChange(saved);
    // Saved here (the dock's sheet or Notifications): its records get the browser's place now, under the same rules as a
    // capture saved straight away (a table with a place, within LOCATE_WINDOW_MS, asked once).
    // When it was recorded (recordedAt), not uploaded: an entry sent from the outbox later is never located.
    void attachBrowserLocation(capture.id, saved, capturedAt(capture)).catch(() => {});
  }

  async function discard() {
    if (!(await post(DISCARD_BODY, "discard"))) return;
    onChange({ ...result, capture: { ...capture, status: "discarded" } });
  }

  const heading = (text: string) => <HeldHeading title={Title} text={text} heard={heard} kind={kind} aside={aside} notice={notice} sheet={sheet} />;
  const body = (children: ReactNode) => <div className={cx("space-y-4", sheet && "min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-1 pb-2")}>{children}</div>;
  const foot = (children: ReactNode) => (
    <div className={cx("shrink-0", sheet ? "px-5 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]" : "pt-1")}>
      {error && <p className="mb-2 text-sm text-bad">{error}</p>}
      {children}
    </div>
  );
  const discardButton = (
    <button
      type="button"
      onClick={() => void discard()}
      disabled={!!saving}
      className="mx-auto block rounded-[var(--radius-pill)] px-4 py-2 text-sm text-ink-3 transition outline-none hover:text-ink focus-visible:ring-4 focus-visible:ring-surface-2 disabled:opacity-50"
    >
      {saving === "discard" ? "Discarding…" : "Discard"}
    </button>
  );
  const wrap = (children: ReactNode) => <div className={cx(sheet ? "flex min-h-0 flex-1 flex-col" : "space-y-4")}>{children}</div>;

  // A known table waiting on a detail: the question, its inputs, and Save.
  if (missing && result.collection) {
    const col = result.collection;
    // One row to answer into, even when the hold stored none (an entry the job gave up on after routing it).
    const rows = edits[col.id] ?? (capture.entries?.length ? capture.entries : [{}]);
    const row = rows[0] ?? {};
    const fields = missing.keys.flatMap((k) => col.fields.find((f) => f.key === k) ?? []);
    const set = (next: Rows) => editRows(col.id, col.fields, rows, next);
    const filledIn = (f: Field) => row[f.key] != null && row[f.key] !== "";
    // A routed entry the pipeline could not fill in needs one value to be worth saving; the agent's question, all of them.
    const answered = missing.any ? fields.some(filledIn) : fields.every(filledIn);
    return wrap(
      <>
        {heading(missing.question)}
        {body(
          <>
            <div className="space-y-3">
              {fields.map((f, n) => (
                <label key={f.key} className="block">
                  <span className="label">{f.label}</span>
                  <FieldInput field={f} value={row[f.key]} autoFocus={n === 0} className="input" onChange={(v) => set(rows.map((r, i) => (i === 0 ? { ...r, [f.key]: v } : r)))} />
                </label>
              ))}
            </div>
            <p className="flex items-center gap-2 text-xs text-ink-3">
              Saving to
              <span className="min-w-0 truncate text-ink-2">{placeName(col.appName, col.label)}</span>
            </p>
            <Disclosure label="What will be saved" open={showFields} onToggle={() => setShowFields((o) => !o)}>
              <EntryFields fields={col.fields} rows={rows} editable={!saving} onChange={set} />
            </Disclosure>
          </>,
        )}
        {foot(
          <>
            <Button
              className="w-full"
              disabled={!!saving || !answered}
              onClick={() => void saveTo({ collectionId: col.id, appName: col.appName, label: col.label, appSlug: col.appSlug, appIcon: col.appIcon ?? null, appIconColor: col.appIconColor ?? null, rows })}
            >
              {saving === col.id ? "Saving…" : "Save"}
            </Button>
            <div className="mt-1">{discardButton}</div>
          </>,
        )}
      </>,
    );
  }

  // Every other table of the person's, grouped by app, for "Another app…".
  const others = otherPlaces(result, offered);
  const choice = (p: Place, opts: { name?: string } = {}) => (
    <Choice
      key={p.collectionId}
      name={opts.name ?? (p.appName || p.label)}
      sub={opts.name ? undefined : p.appName && p.label !== p.appName ? p.label : undefined}
      saving={saving === p.collectionId}
      disabled={!!saving}
      onPick={() => void saveTo(p)}
    />
  );

  return wrap(
    <>
      {heading("Which app is this for?")}
      {body(
        <>
          <div className="space-y-2">
            {offered.map((p) => choice(p))}
            {others.length > 0 && (
              <Choice
                name="Another app…"
                expanded={more}
                disabled={!!saving}
                onPick={() => setMore((m) => !m)}
              />
            )}
            {more && (
              <div className="space-y-2 pt-1">
                {others.map((app) =>
                  app.tables.length === 1 ? (
                    choice(app.tables[0])
                  ) : (
                    <div key={app.appId} className="space-y-1.5">
                      <p className="px-1 pt-1 text-xs text-ink-3">{app.appName}</p>
                      {app.tables.map((p) => choice(p, { name: p.label }))}
                    </div>
                  ),
                )}
              </div>
            )}
          </div>
          {preview && (
            <Disclosure label="What will be saved" open={showFields} onToggle={() => setShowFields((o) => !o)}>
              {previewable.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {previewable.map((p) => (
                    <button
                      key={p.collectionId}
                      type="button"
                      aria-pressed={p.collectionId === preview.collectionId}
                      onClick={() => setPreviewId(p.collectionId)}
                      className={cx(
                        "rounded-[var(--radius-pill)] px-3 py-1 text-xs transition",
                        p.collectionId === preview.collectionId ? "bg-surface-2 text-ink" : "text-ink-3 hover:text-ink",
                      )}
                    >
                      In {placeName(p.appName, p.label)}
                    </button>
                  ))}
                </div>
              )}
              <EntryFields
                fields={fieldsOf(preview.collectionId)}
                rows={rowsOf(preview)}
                editable={!saving}
                onChange={(rows) => editRows(preview.collectionId, fieldsOf(preview.collectionId), rowsOf(preview), rows)}
              />
            </Disclosure>
          )}
        </>,
      )}
      {foot(discardButton)}
    </>,
  );
}

/**
 * A held entry's heading: the question (`text`, rendered by `title`: Drawer.Title in a sheet), `aside` beside it, then
 * smaller and grey what was heard or typed, and `notice`. Also the voice session's heading (HeldCaptureDrawer).
 */
export function HeldHeading({
  title: Title = "p",
  text,
  heard,
  kind = "voice",
  aside,
  notice,
  sheet,
}: {
  title?: ElementType;
  text: string;
  heard?: string;
  kind?: "voice" | "text";
  aside?: ReactNode;
  notice?: ReactNode;
  sheet?: boolean;
}) {
  return (
    <div className={cx("shrink-0", sheet && "px-5 pt-4 pb-4")}>
      <div className="flex items-center justify-between gap-3">
        <Title className="text-base leading-snug font-medium tracking-tight text-ink">{text}</Title>
        {aside}
      </div>
      {heard && (
        <p className="mt-1 text-sm leading-snug text-ink-3">
          {kind === "text" ? "You typed" : "You said"} “{heard}”
        </p>
      )}
      {notice}
    </div>
  );
}

/**
 * A place to tap, at least 56px tall: its name and (muted) its table, in words only (no app icons, as in the Expo app's
 * held sheet). While it saves, it says so.
 */
function Choice({
  name,
  sub,
  saving,
  expanded,
  disabled,
  onPick,
}: {
  name: string;
  sub?: string;
  saving?: boolean;
  /** Set for "Another app…": it opens a list rather than saving. */
  expanded?: boolean;
  disabled?: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onPick}
      disabled={disabled}
      aria-expanded={expanded}
      aria-busy={saving || undefined}
      className={cx(
        "flex min-h-14 w-full items-center gap-3 rounded-[var(--radius-md)] bg-surface px-4 py-2 text-left transition outline-none",
        "hover:bg-surface-2 focus-visible:ring-4 focus-visible:ring-surface-2 active:scale-[0.98] active:bg-surface-2",
        saving ? "bg-surface-2" : "disabled:opacity-50",
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base leading-snug text-ink">{name}</span>
        {sub && <span className="block truncate text-sm leading-snug text-ink-3">{sub}</span>}
      </span>
      {saving ? (
        <span className="flex shrink-0 items-center gap-1.5 text-sm text-ink-2">
          <HugeiconsIcon icon={Loading03Icon} size={16} strokeWidth={1.8} className="animate-spin" />
          Saving…
        </span>
      ) : (
        <HugeiconsIcon
          icon={expanded === undefined ? ArrowRight01Icon : ArrowDown01Icon}
          size={16}
          strokeWidth={1.8}
          className={cx("shrink-0 text-ink-3 transition-transform", expanded && "rotate-180")}
        />
      )}
    </button>
  );
}
