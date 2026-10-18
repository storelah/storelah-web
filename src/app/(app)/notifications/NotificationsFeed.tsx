"use client";

/**
 * The Notifications page's list of what was said or typed, laid out like a phone's notifications: grouped by day, one
 * text row per entry named for the app it went into ("Unsaved" when none) with one quiet status (the shared
 * notificationOf, as the Expo app words it), and an unread dot for entries that arrived since the last visit. A row
 * opens in place to what can be acted on (EntryDetails); `entry` (from a link) arrives with that one open and scrolled
 * to.
 *
 * With `appId` it is that app's Recordings view (apps/[slug]/page.tsx), as the Expo app's LogsFeed is with `app`: only
 * that app's entries, so no app name on each row (the time goes under what was said), and no unread dots, since a
 * visit to one app is not a visit to Notifications.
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
import { useEffect, useRef, useState } from "react";
import { Drawer } from "vaul";
import { NOTIFICATION_LOAD_FAILED, notificationOf, notificationTitle } from "@storelah/shared/logs/notification";
import { CaptureResult, type CaptureResponse } from "@/components/CaptureResult";
import { EntryFields } from "@/components/EntryFields";
import { CAPTURE_CHANGED } from "@/lib/audio/capture-queue";
import { Button, Disclosure, NothingYet } from "@/components/ui";
import { placeName } from "@/lib/held-reason";
import { useLiveCaptures } from "@/lib/audio/use-live-captures";
import { useStoredValue, writeStored } from "@/lib/browser-storage";
import { usePhone } from "@/lib/use-phone";
import type { CaptureLogPage, CaptureLogRow } from "@/lib/apps";
import { dayLabel, groupByDay, timeOfDay } from "./days";
import { MiniPlayer } from "./MiniPlayer";
import { Group, Row, Status } from "./rows";

/**
 * An opened entry, kept to what the person can act on: a held entry's picker (one tap on an app saves it), a saved
 * entry's "View saved data" (folded), and the recording as one "Play audio" button at the right. The model's app and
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

/** With no answer from the server, what to do about it (the Expo app's failureText). */
const NO_ANSWER = "Check your connection, then try again.";

/**
 * GET `url` as JSON. A failure is said as the Expo app's banner says it: what did not load (`what`, from the shared
 * NOTIFICATION_LOAD_FAILED), then why, the server's reason or, with no answer, NO_ANSWER; never a browser's own words
 * ("Failed to fetch").
 */
async function getJson<T>(url: string, what: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init).catch(() => null);
  const json = res ? ((await res.json().catch(() => null)) as (T & { error?: string }) | null) : null;
  if (res?.ok && json) return json;
  throw new Error(`${what}. ${json?.error || NO_ANSWER}`);
}

/** One capture as GET /api/captures/:id gives it: the entries, the table it was saved in and that table's fields. */
function useCaptureView(id: string) {
  const [view, setView] = useState<CaptureResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    getJson<CaptureResponse>(`/api/captures/${id}`, NOTIFICATION_LOAD_FAILED.entry, { cache: "no-store" })
      .then((json) => live && setView(json))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [id]);
  return { view, setView, error };
}

/**
 * "View saved data", folded by default: the app and table, and the row(s) this entry saved there, as they were saved
 * (captures.entries, in the same order as captures.recordIds; later edits in the app are not reflected). Loaded on
 * unfolding.
 */
function StoredData({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Disclosure label="View saved data" open={open} onToggle={() => setOpen((o) => !o)}>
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
  if (rows.length === 0) return <p className="text-xs text-ink-3">Nothing was saved.</p>;
  return (
    <div className="space-y-3">
      <p className="truncate text-xs text-ink-2">{placeName(collection.appName, collection.label)}</p>
      <EntryFields fields={collection.fields} rows={rows} editable={false} onChange={() => {}} />
    </div>
  );
}

/**
 * A held entry's picker (CaptureResult → HeldConfirm): "Which app is this for?", one tap on an app saves it there
 * (or the voice agent's question about a missing detail). Loaded on open from GET /api/captures/:id, which also
 * carries the suggested tables' fields and every table to pick from. Saving or discarding refreshes the list, and the
 * entry then opens to "View saved data".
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

/**
 * An entry on a phone, as a bottom sheet (Vaul, like the app editor): the app it went into and its status as the row
 * says them, what was heard and when, then the same details as on a computer (a held entry's picker or a saved one's
 * "View saved data", and "Play audio").
 */
function EntrySheet({ c, onClose }: { c: CaptureLogRow | null; onClose: () => void }) {
  const n = c ? notificationOf(c) : null;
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
          {c && n && (
            <>
              <div className="shrink-0 space-y-1 px-5 pb-4 pt-4">
                <p className="flex items-center gap-2.5">
                  <span className="min-w-0 truncate text-sm font-medium text-ink">{n.app}</span>
                  {n.status && <Status state={n.state} text={n.status} />}
                </p>
                <Drawer.Title className="text-[15px] leading-snug text-ink">{c.transcript ? notificationTitle(c) : <em className="text-ink-3">{notificationTitle(c)}</em>}</Drawer.Title>
                <p className="text-xs text-ink-3">{timeOfDay(c.createdAt)}</p>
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

const isSaved = (c: CaptureLogRow) => c.status === "saved" || c.status === "confirmed";

const SEEN_KEY = "logs:seen-at";

/**
 * The moment of the last visit, for this visit's dots: read once, as soon as the browser's storage can be read
 * (Infinity before that and on the server: no dots rather than every dot), and kept for the whole visit. Right after
 * that read the visit is recorded as seen, so it does not depend on how the page is left (a client-side navigation, a
 * refresh, a closed tab). It is recorded again on leaving (unmount, hidden, pagehide), so entries that arrived while
 * the page was open are not new next time. `newest`: the newest entry's time, recorded when later than the browser's
 * clock (a clock running behind the server's would otherwise leave those entries new). `track` is false for one app's
 * Recordings: that visit is neither read nor recorded, so no row gets a dot and Notifications keeps its own.
 */
function useLastVisit(newest: number, track: boolean): number {
  const stored = useStoredValue("local", SEEN_KEY);
  const [last, setLast] = useState<number | undefined>(undefined);
  if (track && last === undefined && stored !== undefined) setLast(Number(stored ?? 0));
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

export function NotificationsFeed({ initial, now, entry = null, appId }: { initial: CaptureLogPage; now: string; entry?: string | null; appId?: string }) {
  const scoped = appId != null;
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

  const lastVisit = useLastVisit(rows.length ? new Date(rows[0].createdAt).getTime() : 0, !scoped);
  const unread = (c: CaptureLogRow) => new Date(c.createdAt).getTime() > lastVisit;
  useLiveCaptures(rows.filter((c) => c.status === "processing").map((c) => c.id));

  async function loadMore() {
    if (!cursor) return;
    setBusy(true);
    setError(null);
    try {
      const json = await getJson<CaptureLogPage>(`/api/captures?cursor=${encodeURIComponent(cursor)}${appId ? `&app=${encodeURIComponent(appId)}` : ""}`, NOTIFICATION_LOAD_FAILED.more);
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

  // Below `sm` an entry opens in a bottom sheet instead of expanding in the list.
  const phone = usePhone();
  const sheet = phone ? (rows.find((c) => c.id === open) ?? null) : null;
  const today = new Date(now);

  if (rows.length === 0) return <NothingYet>{scoped ? "Everything you say or type into this app" : "Everything you say or type"} will be listed here. Tap the record button and talk.</NothingYet>;

  return (
    <div className="space-y-6">
      {groupByDay(rows, (c) => c.createdAt).map((g) => (
        <Group key={g.key} label={dayLabel(g.key, today)}>
          {g.items.map((c) => {
            const expanded = !phone && open === c.id;
            const n = notificationOf(c);
            return (
              <li key={c.id} id={`log-${c.id}`} className="scroll-mt-24">
                <Row
                  as="button"
                  onClick={() => toggle(c.id)}
                  expanded={expanded}
                  unread={unread(c)}
                  label={scoped ? undefined : n.app}
                  title={c.transcript ? notificationTitle(c) : <em className="text-ink-3">{notificationTitle(c)}</em>}
                  meta={timeOfDay(c.createdAt)}
                  status={n.status ? { state: n.state, text: n.status } : undefined}
                />
                {expanded && (
                  <div className="pb-5 pl-5 pr-4 pt-1">
                    <EntryDetails c={c} />
                  </div>
                )}
              </li>
            );
          })}
        </Group>
      ))}

      <EntrySheet c={sheet} onClose={() => setOpen(null)} />

      {(cursor || error) && (
        <div className="flex flex-wrap items-center justify-center gap-3">
          {error && <p className="text-center text-xs text-bad">{error}</p>}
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
