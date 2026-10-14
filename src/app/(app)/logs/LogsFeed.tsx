"use client";

/**
 * The Logs page's list of what was said or typed, laid out like a phone's notifications: grouped by day, one row per
 * entry with a tile tinted by its outcome and an unread dot for entries that arrived since the last visit. A row opens
 * in place to the recording and the details stored with it (the same Details as the app's Recordings view); `entry`
 * (from a link) arrives with that one open and scrolled to.
 *
 * "Read" is per browser, as a phone's notifications screen: nothing to tick off, and no row has to be opened. The
 * moment of the last visit is kept in localStorage; on arriving the page reads it (dots go on what arrived since), then
 * records this visit at once, so the next visit or a refresh starts clean (useLastVisit). Entries that arrive while
 * the page is open keep their dot for this visit only.
 *
 * Entries are processed in the background (src/lib/ingest/jobs.ts), so a row can still be "processing". The list
 * refreshes itself while any row is, when the record button reports a capture accepted or finished
 * (`capture:changed`), and when the tab comes back into view, so entries that finished while the person was away
 * show their outcome without a reload.
 */
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { Drawer } from "vaul";
import { ArrowDown01Icon, FloppyDiskIcon, HelpCircleIcon, InformationCircleIcon, Mic01Icon, TextFontIcon } from "@hugeicons/core-free-icons";
import { AppIcon } from "@/components/AppIcon";
import { STATUS } from "@/components/CaptureLog";
import { CaptureResult, type CaptureResponse } from "@/components/CaptureResult";
import { EntryFields } from "@/components/EntryFields";
import { CAPTURE_CHANGED } from "@/lib/audio/capture-queue";
import { appIconOf } from "@/lib/app-icons";
import { Button, Disclosure, NothingYet, cx } from "@/components/ui";
import { heldReason, placeName } from "@/lib/held-reason";
import { useLiveCaptures } from "@/lib/audio/use-live-captures";
import { useStoredValue, writeStored } from "@/lib/browser-storage";
import type { CaptureLogPage, CaptureLogRow } from "@/lib/apps";
import { dayLabel, groupByDay, timeOfDay } from "./days";
import { MiniPlayer } from "./MiniPlayer";
import { Group, Row, Tile } from "./rows";


/**
 * A status drawn as a bare icon, no tile: the amber question mark of an entry waiting on the person. A question, not a
 * warning triangle: nothing went wrong, the entry just needs an answer (which app, or a missing detail; heldReason).
 * Amber is the status colour for "waiting on you". One size and stroke wherever it appears (rows, the banner, the key).
 */
function Mark({ icon, tone, label, box = "h-10 w-10" }: { icon: IconSvgElement; tone: string; label: string; box?: string }) {
  return (
    <span role="img" aria-label={label} title={label} className={cx("flex shrink-0 items-center justify-center", box, tone)}>
      <HugeiconsIcon icon={icon} size={22} strokeWidth={2} />
    </span>
  );
}

/**
 * "Not saved", drawn quietly: the save icon struck through, in grey. Nothing went wrong that needs the person; the
 * words just did not become an entry, so it does not get an alarming red cross.
 */
function NotSavedMark() {
  return (
    <span role="img" aria-label="Not saved" title="Not saved" className="relative flex h-10 w-10 shrink-0 items-center justify-center text-ink-3">
      <HugeiconsIcon icon={FloppyDiskIcon} size={22} strokeWidth={1.8} />
      <svg aria-hidden viewBox="0 0 24 24" className="absolute size-[22px]" fill="none" strokeLinecap="round">
        <line x1="3.5" y1="3.5" x2="20.5" y2="20.5" stroke="currentColor" strokeWidth={1.8} />
      </svg>
    </span>
  );
}

/**
 * What a row leads with: the app the entry was filed into (its home-screen icon), the grey struck-through save icon
 * when it was not saved, the amber question mark when it waits on the person, otherwise the status tile (working on
 * it, discarded) with a mic or keyboard glyph. LogsIconsHelp explains each; keep the two in step.
 */
function Lead({ c }: { c: CaptureLogRow }) {
  const status = STATUS[c.status] ?? STATUS.failed;
  if (c.status === "failed") return <NotSavedMark />;
  if (c.status === "needs_confirmation") return <Mark icon={HelpCircleIcon} tone="text-warn" label="Needs confirming" />;
  if (c.status === "processing") return <Tile tone={TONE.processing} icon={status.icon} label="Working on it" />;
  if ((c.status === "saved" || c.status === "confirmed") && c.appSlug && c.appName) {
    const { icon } = appIconOf({ slug: c.appSlug, name: c.appName, icon: c.appIcon, iconColor: c.appIconColor });
    return (
      <span role="img" aria-label={`Saved to ${c.appName}`} title={c.appName} className="flex h-10 w-10 shrink-0 items-center justify-center">
        <AppIcon icon={icon} size={40} />
      </span>
    );
  }
  return <Tile tone={TONE[c.status] ?? TONE.failed} icon={c.kind === "voice" ? Mic01Icon : TextFontIcon} label={`${c.kind === "voice" ? "Spoken" : "Typed"}, ${status.text}`} />;
}

/**
 * An opened entry, kept to what the person can act on: a held entry's picker (one tap on an app saves it), a saved
 * entry's "View stored data" (folded), and the recording as one "Play audio" button at the right. The model's app and
 * table split is not shown: as bars it read like progress and said nothing the row does not. The time and day are in
 * the row and its group header.
 */
function EntryDetails({ c }: { c: CaptureLogRow }) {
  return (
    <div className="space-y-4">
      {c.status === "needs_confirmation" && <HeldEntry id={c.id} />}
      {isSaved(c) && <StoredData id={c.id} />}
      {hasRecording(c) && (
        <div className="flex justify-end">
          <MiniPlayer src={`/api/captures/${c.id}/audio`} />
        </div>
      )}
    </div>
  );
}

/** One capture as GET /api/captures/:id gives it: the entries, the table it was filed in and that table's fields. */
function useCaptureView(id: string) {
  const [view, setView] = useState<CaptureResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/captures/${id}`, { cache: "no-store" })
      .then(async (res) => {
        const json = (await res.json()) as CaptureResponse & { error?: string };
        if (!res.ok) throw new Error(json.error ?? "Could not load this entry.");
        if (live) setView(json);
      })
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [id]);
  return { view, setView, error };
}

/**
 * "View stored data", folded by default: the app and table, and the row(s) this entry saved there, as they were saved
 * (captures.entries, in the same order as captures.recordIds; later edits in the app are not reflected). Loaded on
 * unfolding.
 */
function StoredData({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Disclosure label="View stored data" open={open} onToggle={() => setOpen((o) => !o)}>
      <StoredRows id={id} />
    </Disclosure>
  );
}

function StoredRows({ id }: { id: string }) {
  const { view, error } = useCaptureView(id);
  if (error) return <p className="text-xs text-bad">{error}</p>;
  if (!view) return <p className="text-xs text-ink-3">Loading…</p>;
  const { collection } = view;
  const rows = view.capture.entries ?? [];
  if (!collection) return <p className="text-xs text-ink-3">Its table no longer exists.</p>;
  if (rows.length === 0) return <p className="text-xs text-ink-3">Nothing stored.</p>;
  return (
    <div className="space-y-3">
      <p className="flex items-center gap-2 text-xs text-ink-3">
        <AppIcon icon={appIconOf({ slug: collection.appSlug, name: collection.appName, icon: collection.appIcon, iconColor: collection.appIconColor }).icon} size={18} />
        <span className="min-w-0 truncate text-ink-2">{placeName(collection.appName, collection.label)}</span>
      </p>
      <EntryFields fields={collection.fields} rows={rows} editable={false} onChange={() => {}} />
    </div>
  );
}

/**
 * A held entry's picker (CaptureResult → HeldConfirm): "Which app is this for?", one tap on an app saves it there
 * (or the voice agent's question about a missing detail). Loaded on open from GET /api/captures/:id, which also
 * carries the suggested tables' fields and every table to pick from. Saving or discarding refreshes the list, and the
 * entry then opens to "View stored data".
 */
function HeldEntry({ id }: { id: string }) {
  const { view, setView, error } = useCaptureView(id);
  if (error) return <p className="text-xs text-bad">{error}</p>;
  if (!view) return <p className="text-xs text-ink-3">Loading…</p>;
  return (
    <CaptureResult
      embedded
      result={view}
      onChange={(next) => {
        setView(next);
        window.dispatchEvent(new Event(CAPTURE_CHANGED));
      }}
    />
  );
}

const hasRecording = (c: CaptureLogRow) => c.kind === "voice" && !!c.mediaKey;

/** Below `sm` an entry opens in a bottom sheet instead of expanding in the list. */
const PHONE = "(max-width: 639px)";
function subscribePhone(onChange: () => void) {
  const q = window.matchMedia(PHONE);
  q.addEventListener("change", onChange);
  return () => q.removeEventListener("change", onChange);
}
const usePhone = () => useSyncExternalStore(subscribePhone, () => window.matchMedia(PHONE).matches, () => false);

/**
 * An entry on a phone, as a bottom sheet (Vaul, like the app editor): what was heard and when, then the same details
 * as on a computer (a held entry's picker or a saved one's "View stored data", and "Play audio").
 */
function EntrySheet({ c, outcome, onClose }: { c: CaptureLogRow | null; outcome: string; onClose: () => void }) {
  return (
    <Drawer.Root open={!!c} onOpenChange={(o) => !o && onClose()}>
      <Drawer.Portal>
        {/* Above the record button (z-50). */}
        <Drawer.Overlay className="fixed inset-0 z-[80] bg-ink/25 backdrop-blur-[2px]" />
        <Drawer.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-[80] mx-auto flex max-h-[85dvh] w-full max-w-lg flex-col rounded-t-[var(--radius-xl)] border border-b-0 border-line bg-bg outline-none"
        >
          <Drawer.Handle className="mt-3 shrink-0 bg-surface-2!" />
          {c && (
            <>
              <div className="flex shrink-0 items-start gap-3 px-5 pb-4 pt-4">
                <Lead c={c} />
                <div className="min-w-0 flex-1">
                  <Drawer.Title className="text-[15px] leading-snug text-ink">{c.transcript ? `“${c.transcript}”` : <em className="text-ink-3">{c.status === "processing" ? "Listening back…" : "Nothing heard"}</em>}</Drawer.Title>
                  <p className="mt-1 text-xs text-ink-3">{metaOf(c, outcome)}</p>
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-1 pb-[max(1rem,env(safe-area-inset-bottom))]">
                <EntryDetails c={c} />
              </div>
            </>
          )}
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

/**
 * What an entry's row and sheet say after the time. Nothing for one that was saved under its app's icon (Lead: the icon
 * says where, and "View stored data" shows it), "Saved" for one whose app or table has since been deleted (no icon to
 * say so), nothing for one not saved (its icon says so). A held one says what it waits on ("Pick an app", "Missing
 * details"; heldReason); any other its status ("Working on it", "Discarded").
 */
function outcomeOf(c: CaptureLogRow) {
  if (isSaved(c)) return c.appSlug && c.appName ? "" : "Saved";
  if (c.status === "failed") return "";
  if (c.status === "needs_confirmation") return heldReason(c).short;
  return (STATUS[c.status] ?? STATUS.failed).text;
}

const isSaved = (c: CaptureLogRow) => c.status === "saved" || c.status === "confirmed";

/** The row's second line: the time, then the outcome when there is one. */
const metaOf = (c: CaptureLogRow, outcome: string) => (outcome ? `${timeOfDay(c.createdAt)} · ${outcome}` : timeOfDay(c.createdAt));

const SEEN_KEY = "logs:seen-at";

/** Tile colours by outcome: green saved, amber waiting on the person, red not saved, grey set aside. */
const TONE: Record<string, string> = {
  processing: "bg-surface-2 text-ink-3 [&_svg]:animate-spin",
  saved: "bg-ok/12 text-ok",
  confirmed: "bg-ok/12 text-ok",
  needs_confirmation: "bg-warn/14 text-warn",
  failed: "bg-surface-2 text-ink-3",
  discarded: "bg-surface-2 text-ink-3",
};

/**
 * The moment of the last visit, for this visit's dots: read once, as soon as the browser's storage can be read
 * (Infinity before that and on the server: no dots rather than every dot), and kept for the whole visit. Right after
 * that read the visit is recorded as seen, so it does not depend on how the page is left (a client-side navigation, a
 * refresh, a closed tab). It is recorded again on leaving (unmount, hidden, pagehide), so entries that arrived while
 * the page was open are not new next time. `newest`: the newest entry's time, recorded when later than the browser's
 * clock (a clock running behind the server's would otherwise leave those entries new).
 */
function useLastVisit(newest: number): number {
  const stored = useStoredValue("local", SEEN_KEY);
  const [last, setLast] = useState<number | undefined>(undefined);
  if (last === undefined && stored !== undefined) setLast(Number(stored ?? 0));
  const newestRef = useRef(newest);
  useEffect(() => {
    newestRef.current = newest;
  });
  const read = last !== undefined;
  useEffect(() => {
    if (!read) return;
    const record = () => writeStored("local", SEEN_KEY, String(Math.max(Date.now(), newestRef.current)));
    const onHidden = () => document.visibilityState === "hidden" && record();
    record();
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", record);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", record);
      record();
    };
  }, [read]);
  return last ?? Infinity;
}

export function LogsFeed({ initial, now, entry = null }: { initial: CaptureLogPage; now: string; entry?: string | null }) {
  const [open, setOpen] = useState<string | null>(entry);
  // Another entry asked for (a link followed while this page is open): open that one instead.
  const [asked, setAsked] = useState(entry);
  if (entry !== asked) {
    setAsked(entry);
    if (entry) setOpen(entry);
  }
  useEffect(() => {
    if (entry) document.getElementById(`log-${entry}`)?.scrollIntoView({ block: "center" });
  }, [entry]);
  const [loaded, setLoaded] = useState<{ base: CaptureLogPage; more: CaptureLogRow[]; cursor: string | null }>({ base: initial, more: [], cursor: initial.nextCursor });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A refresh hands in a new first page; pages fetched on top of the old one are dropped.
  const { more, cursor } = loaded.base === initial ? loaded : { more: [], cursor: initial.nextCursor };
  const rows = [...initial.rows, ...more];

  const lastVisit = useLastVisit(rows.length ? new Date(rows[0].createdAt).getTime() : 0);
  const unread = (c: CaptureLogRow) => new Date(c.createdAt).getTime() > lastVisit;
  useLiveCaptures(rows.filter((c) => c.status === "processing").map((c) => c.id));

  async function loadMore() {
    if (!cursor) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/captures?cursor=${encodeURIComponent(cursor)}`);
      const json = (await res.json()) as CaptureLogPage & { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Could not load more.");
      setLoaded({ base: initial, more: [...more, ...json.rows], cursor: json.nextCursor });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function toggle(id: string) {
    setOpen((cur) => (cur === id ? null : id));
  }

  const phone = usePhone();
  const sheet = phone ? (rows.find((c) => c.id === open) ?? null) : null;
  const waiting = rows.filter((c) => c.status === "needs_confirmation").length;
  const today = new Date(now);

  if (rows.length === 0) return <NothingYet>Everything you say or type will be listed here. Tap the record button and talk.</NothingYet>;

  return (
    <div className="space-y-6">
      {waiting > 0 && (
        <div role="status" className="surface-muted flex items-center gap-3 px-4 py-3.5">
          <Mark icon={HelpCircleIcon} tone="text-warn" label="Needs confirming" box="h-6 w-6" />
          <p className="min-w-0 text-sm font-medium text-ink">{waiting === 1 ? "1 entry needs confirming" : `${waiting} entries need confirming`}</p>
        </div>
      )}

      {groupByDay(rows, (c) => c.createdAt).map((g) => (
        <Group key={g.key} label={dayLabel(g.key, today)}>
          {g.items.map((c) => {
            const expanded = !phone && open === c.id;
            const outcome = outcomeOf(c);
            return (
              <li key={c.id} id={`log-${c.id}`} className="scroll-mt-24">
                <Row
                  as="button"
                  onClick={() => toggle(c.id)}
                  expanded={expanded}
                  unread={unread(c)}
                  tile={<Lead c={c} />}
                  title={c.transcript ? `“${c.transcript}”` : <em className="text-ink-3">{c.status === "processing" ? "Listening back…" : "Nothing heard"}</em>}
                  meta={metaOf(c, outcome)}
                  trailing={<HugeiconsIcon icon={ArrowDown01Icon} size={16} strokeWidth={1.8} className={cx("text-ink-3 transition-transform", expanded && "rotate-180")} />}
                />
                {expanded && (
                  <div className="pb-5 pl-[4.25rem] pr-4 pt-1">
                    <EntryDetails c={c} />
                  </div>
                )}
              </li>
            );
          })}
        </Group>
      ))}

      <EntrySheet c={sheet} outcome={sheet ? outcomeOf(sheet) : ""} onClose={() => setOpen(null)} />

      {(cursor || error) && (
        <div className="flex items-center justify-center gap-3">
          {error && <p className="text-xs text-bad">{error}</p>}
          {cursor && (
            <Button size="sm" variant="secondary" onClick={loadMore} disabled={busy}>
              {busy ? "Loading…" : "Load more"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The Logs header's "i": a key to the icons a row can lead with, drawn with the very marks Lead uses, in the order they
 * matter, in a bottom sheet like an entry's. Kept next to Lead so the two stay in step.
 */
export function LogsIconsHelp() {
  const [open, setOpen] = useState(false);
  const saved = appIconOf({ slug: "money", name: "Money" }).icon;
  const items: { mark: ReactNode; title: string; text: string }[] = [
    {
      mark: (
        <span className="flex h-10 w-10 shrink-0 items-center justify-center">
          <AppIcon icon={saved} size={40} />
        </span>
      ),
      title: "Saved",
      text: "The icon is the app it went into. Open it and tap View stored data to see what was saved.",
    },
    {
      mark: <Mark icon={HelpCircleIcon} tone="text-warn" label="Needs confirming" />,
      title: "Needs you",
      text: "Not saved yet: we weren't sure which app it goes in. Tap it and pick one. A few ask for a missing detail instead.",
    },
    { mark: <NotSavedMark />, title: "Not saved", text: "Nothing in it could become an entry, for example nothing was heard or it matched none of your apps." },
    { mark: <Tile tone={TONE.processing} icon={STATUS.processing.icon} />, title: "Working on it", text: "Still being sorted. It updates by itself." },
    { mark: <Tile tone={TONE.discarded} icon={Mic01Icon} />, title: "Discarded", text: "You chose not to save it. The mic means it was spoken, the T that it was typed." },
    {
      mark: (
        <span className="flex h-10 w-10 shrink-0 items-center justify-center">
          <span className="h-2 w-2 rounded-full bg-data" />
        </span>
      ),
      title: "Blue dot",
      text: "New since your last visit.",
    },
  ];
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="What these icons mean"
        title="What these icons mean"
        className="flex h-10 w-10 items-center justify-center rounded-full text-ink-2 outline-none transition hover:bg-surface hover:text-ink focus-visible:ring-4 focus-visible:ring-surface-2"
      >
        <HugeiconsIcon icon={InformationCircleIcon} size={22} strokeWidth={1.8} />
      </button>
      {/* A bottom sheet like the entry sheet, above the record button (z-50). */}
      <Drawer.Root open={open} onOpenChange={setOpen}>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-[80] bg-ink/25 backdrop-blur-[2px]" />
          <Drawer.Content
            aria-describedby={undefined}
            className="fixed inset-x-0 bottom-0 z-[80] mx-auto flex max-h-[85dvh] w-full max-w-lg flex-col rounded-t-[var(--radius-xl)] border border-b-0 border-line bg-bg outline-none"
          >
            <Drawer.Handle className="mt-3 shrink-0 bg-surface-2!" />
            <Drawer.Title className="shrink-0 px-5 pt-4 pb-2 text-base font-medium tracking-tight text-ink">What these icons mean</Drawer.Title>
            <ul className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-5 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
              {items.map((it) => (
                <li key={it.title} className="flex items-start gap-3.5">
                  {it.mark}
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink">{it.title}</p>
                    <p className="text-sm text-ink-2">{it.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </>
  );
}
