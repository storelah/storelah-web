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
 * The voice agent's other hold, a known table waiting on a detail (heldMissing), asks its question instead ("How much
 * was it?") with only those inputs, Save, and a small "Saving to" line.
 *
 * Used by the record button's sheet (HeldCaptureDrawer: `sheet`, `title` its Drawer.Title, `heard`, `aside` the voice
 * button) and the Logs entry (through CaptureResult, without the heading's "You said": the row shows it). In a sheet the
 * heading stays at the top and Discard (with Save) at the foot while the middle scrolls.
 */
import { useRef, useState, type ElementType, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon, ArrowRight01Icon, GridViewIcon, Loading03Icon } from "@hugeicons/core-free-icons";
import { AppIcon } from "@/components/AppIcon";
import { EntryFields } from "@/components/EntryFields";
import type { CaptureResponse } from "@/components/CaptureResult";
import { Button, cx } from "@/components/ui";
import { appIconOf } from "@/lib/app-icons";
import { heldMissing, heldPlaces, placeName, type HeldPlaceOption } from "@/lib/held-reason";
import type { Field } from "@/lib/db/schema";

type Rows = Record<string, unknown>[];
/** A place as the picker draws it: its current names and icon, and the entry built for it (when one was). */
type Place = { collectionId: string; appName: string; label: string; appSlug: string; appIcon: string | null; appIconColor: string | null; rows?: Rows };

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
  const all = result.places;
  const known = (id: string) => all?.find((p) => p.collectionId === id);
  // Offered places with their current names; a table deleted since is not offered (when the list is known).
  const offered: Place[] = heldPlaces(capture).flatMap((p) => {
    const now = known(p.collectionId);
    if (all && !now) return [];
    const own = p.collectionId === capture.collectionId ? (capture.entries ?? undefined) : undefined;
    const base = now ?? { collectionId: p.collectionId, appName: p.appName, label: p.label, appSlug: "", appIcon: null, appIconColor: null };
    return [{ ...base, appName: base.appName || result.collection?.appName || "", label: base.label || result.collection?.label || "", appSlug: base.appSlug || result.collection?.appSlug || "", rows: p.entries?.length ? p.entries : own }];
  });
  const fieldsOf = (id: string): Field[] => (id === result.collection?.id ? result.collection.fields : (result.suggestionFields?.[id] ?? []));
  const missing = result.collection ? heldMissing(capture, result.collection.fields) : null;

  /** The rows as edited here, per table; a table not edited saves what was built for it. */
  const [edits, setEdits] = useState<Record<string, Rows>>({});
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
    try {
      const res = await fetch(`/api/captures/${capture.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const json = (await res.json()) as { error?: string; errors?: string[]; collectionId?: string; entries?: Rows; fields?: Field[] };
      if (!res.ok) throw new Error(json.error ?? json.errors?.join("; ") ?? "Could not save it.");
      return json;
    } catch (e) {
      // Saved or discarded elsewhere meanwhile (another tab, the voice agent): show how it ended instead of the error.
      const now = await fetch(`/api/captures/${capture.id}`, { cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<CaptureResponse>) : null))
        .catch(() => null);
      inFlight.current = false;
      setSaving(null);
      if (now && now.capture.status !== "needs_confirmation") onChange(now);
      else setError((e as Error).message);
      return null;
    }
  }

  /** One tap: saved into that table. The rows edited here go with it; else the server uses or builds its own. */
  async function saveTo(place: Place) {
    const json = await post({ action: "confirm", collectionId: place.collectionId, entries: edits[place.collectionId] ?? [] }, place.collectionId);
    if (!json) return;
    onChange({
      ...result,
      // The table's fields from the server: a table picked from "Another app…" has none here.
      collection: { id: place.collectionId, key: "", label: place.label, appSlug: place.appSlug, appName: place.appName, appIcon: place.appIcon, appIconColor: place.appIconColor, fields: json.fields ?? fieldsOf(place.collectionId) },
      capture: { ...capture, status: "confirmed", collectionId: place.collectionId, entries: json.entries ?? rowsOf(place) },
    });
  }

  async function discard() {
    if (!(await post({ action: "discard" }, "discard"))) return;
    onChange({ ...result, capture: { ...capture, status: "discarded" } });
  }

  const heading = (text: string) => (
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
    const rows = edits[col.id] ?? capture.entries ?? [{}];
    const row = rows[0] ?? {};
    const fields = missing.keys.flatMap((k) => col.fields.find((f) => f.key === k) ?? []);
    const set = (next: Rows) => setEdits((cur) => ({ ...cur, [col.id]: next }));
    const answered = fields.every((f) => row[f.key] != null && row[f.key] !== "");
    const { icon } = appIconOf({ slug: col.appSlug, name: col.appName, icon: col.appIcon, iconColor: col.appIconColor });
    return wrap(
      <>
        {heading(missing.question)}
        {body(
          <>
            <div className="space-y-3">
              {fields.map((f, n) => (
                <label key={f.key} className="block">
                  <span className="label">{f.label}</span>
                  <DetailInput field={f} value={row[f.key]} autoFocus={n === 0} onChange={(v) => set(rows.map((r, i) => (i === 0 ? { ...r, [f.key]: v } : r)))} />
                </label>
              ))}
            </div>
            <p className="flex items-center gap-2 text-xs text-ink-3">
              Saving to
              <AppIcon icon={icon} size={18} />
              <span className="min-w-0 truncate text-ink-2">{placeName(col.appName, col.label)}</span>
            </p>
            <Disclosure open={showFields} onToggle={() => setShowFields((o) => !o)}>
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
  const others = groupByApp((all ?? []).filter((p) => !offered.some((o) => o.collectionId === p.collectionId)));
  const choice = (p: Place, opts: { icon?: boolean; name?: string } = {}) => (
    <Choice
      key={p.collectionId}
      icon={opts.icon === false ? undefined : <AppIcon icon={appIconOf({ slug: p.appSlug, name: p.appName, icon: p.appIcon, iconColor: p.appIconColor }).icon} size={32} />}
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
                icon={
                  <span className="flex h-8 w-8 items-center justify-center text-ink-3">
                    <HugeiconsIcon icon={GridViewIcon} size={20} strokeWidth={1.8} />
                  </span>
                }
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
                      <p className="flex items-center gap-2 px-1 pt-1 text-xs text-ink-3">
                        <AppIcon icon={appIconOf({ slug: app.appSlug, name: app.appName, icon: app.appIcon, iconColor: app.appIconColor }).icon} size={18} />
                        {app.appName}
                      </p>
                      {app.tables.map((p) => choice(p, { icon: false, name: p.label }))}
                    </div>
                  ),
                )}
              </div>
            )}
          </div>
          {preview && (
            <Disclosure open={showFields} onToggle={() => setShowFields((o) => !o)}>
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
                onChange={(rows) => setEdits((cur) => ({ ...cur, [preview.collectionId]: rows }))}
              />
            </Disclosure>
          )}
        </>,
      )}
      {foot(discardButton)}
    </>,
  );
}

/** A place to tap, at least 56px tall: its icon, its name and (muted) its table. While it saves, it says so. */
function Choice({
  icon,
  name,
  sub,
  saving,
  expanded,
  disabled,
  onPick,
}: {
  icon?: ReactNode;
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
        "flex min-h-14 w-full items-center gap-3 rounded-[var(--radius-md)] bg-surface px-3 py-2 text-left transition outline-none",
        "hover:bg-surface-2 focus-visible:ring-4 focus-visible:ring-surface-2 active:scale-[0.98] active:bg-surface-2",
        saving ? "bg-surface-2" : "disabled:opacity-50",
        !icon && "pl-4",
      )}
    >
      {icon}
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

/** "What will be saved", folded away by default. */
function Disclosure({ open, onToggle, children }: { open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div className="space-y-3">
      <button type="button" onClick={onToggle} aria-expanded={open} className="-mx-1 flex items-center gap-1 rounded-[var(--radius-pill)] px-1 py-1 text-sm text-ink-3 transition hover:text-ink">
        What will be saved
        <HugeiconsIcon icon={ArrowDown01Icon} size={14} strokeWidth={1.8} className={cx("transition-transform", open && "rotate-180")} />
      </button>
      {open && children}
    </div>
  );
}

/** An input for one missing detail, by its column's type. Empty reads as null. */
function DetailInput({ field, value, autoFocus, onChange }: { field: Field; value: unknown; autoFocus?: boolean; onChange: (v: unknown) => void }) {
  if (field.type === "select" || field.type === "boolean") {
    const choices = field.type === "boolean" ? [{ value: "true", label: "Yes" }, { value: "false", label: "No" }] : (field.options.choices ?? []);
    return (
      <select
        autoFocus={autoFocus}
        className="input"
        value={value == null ? "" : String(value)}
        onChange={(e) => onChange(e.target.value === "" ? null : field.type === "boolean" ? e.target.value === "true" : e.target.value)}
      >
        <option value="">Choose…</option>
        {choices.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
    );
  }
  const numeric = field.type === "number" || field.type === "currency";
  // A date-time is stored as an ISO instant and the input speaks local "YYYY-MM-DDTHH:mm": converted both ways.
  const datetime = field.type === "datetime";
  return (
    <input
      autoFocus={autoFocus}
      className="input"
      type={numeric ? "number" : field.type === "date" ? "date" : datetime ? "datetime-local" : "text"}
      step="any"
      inputMode={numeric ? "decimal" : undefined}
      value={value == null ? "" : datetime ? toLocalInput(String(value)) : String(value)}
      onChange={(e) => {
        const v = e.target.value;
        const at = datetime && v ? new Date(v) : null;
        onChange(v === "" ? null : at ? (Number.isNaN(at.getTime()) ? null : at.toISOString()) : v);
      }}
    />
  );
}

/** An ISO instant as a datetime-local input's value, in the browser's time zone; "" when it is not a date. */
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function groupByApp(places: HeldPlaceOption[]) {
  const apps: (Pick<HeldPlaceOption, "appId" | "appName" | "appSlug" | "appIcon" | "appIconColor"> & { tables: Place[] })[] = [];
  for (const p of places) {
    let app = apps.find((a) => a.appId === p.appId);
    if (!app) apps.push((app = { appId: p.appId, appName: p.appName, appSlug: p.appSlug, appIcon: p.appIcon, appIconColor: p.appIconColor, tables: [] }));
    app.tables.push(p);
  }
  return apps;
}
