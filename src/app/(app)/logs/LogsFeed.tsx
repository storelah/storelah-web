"use client";

/**
 * The Logs page's list of what was said or typed, laid out like a phone's notifications: grouped by day, one row per
 * entry with a tile tinted by its outcome, an unread dot for entries that arrived since the last visit, and
 * "Mark all read". A row opens in place to the recording and the details stored with it (the same Details as the
 * app's Recordings view); `entry` (a sidebar row) arrives with that one open and scrolled to.
 *
 * "Read" is per browser: the moment of the previous visit is kept in localStorage. It moves forward when the person
 * leaves the page (so what is new stays marked while they look) or at once with "Mark all read".
 *
 * Entries are processed in the background (src/lib/ingest/jobs.ts), so a row can still be "processing". The list
 * refreshes itself while any row is, when the record button reports a capture accepted or finished
 * (`capture:changed`), and when the tab comes back into view, so entries that finished while the person was away
 * show their outcome without a reload.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { Drawer } from "vaul";
import { Alert02Icon, ArrowDown01Icon, FloppyDiskIcon, Mic01Icon, TextFontIcon } from "@hugeicons/core-free-icons";
import { AppIcon } from "@/components/AppIcon";
import { STATUS } from "@/components/CaptureLog";
import { CaptureResult, type CaptureResponse } from "@/components/CaptureResult";
import { Distribution } from "@/components/Distribution";
import { CAPTURE_CHANGED } from "@/lib/audio/capture-queue";
import { appIconOf } from "@/lib/app-icons";
import { Button, NothingYet, cx } from "@/components/ui";
import { useLiveCaptures } from "@/lib/audio/use-live-captures";
import { useStoredValue, writeStored } from "@/lib/browser-storage";
import type { CaptureLogPage, CaptureLogRow } from "@/lib/apps";
import { dayLabel, groupByDay, timeOfDay } from "./days";
import { MiniPlayer } from "./MiniPlayer";
import { Group, Row, Tile } from "./rows";


/**
 * What a row leads with: the app the entry was filed into (its home-screen icon), a bare red cross when it failed,
 * otherwise the status tile (needs confirming, discarded) with a mic or keyboard glyph.
 */
/**
 * A status drawn as a bare icon, no tile: the red cross of a failed entry, the amber warning of one that needs
 * confirming. One size and stroke for both, so they read as a set wherever they appear (rows, the banner).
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

function Lead({ c }: { c: CaptureLogRow }) {
  const status = STATUS[c.status] ?? STATUS.failed;
  if (c.status === "failed") return <NotSavedMark />;
  if (c.status === "needs_confirmation") return <Mark icon={Alert02Icon} tone="text-warn" label="Needs confirming" />;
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
 * An opened entry, kept to what the row does not already say: where the model leaned, and the recording. The time is
 * in the row's meta line and the day in its group header, so neither is repeated here.
 */
function EntryDetails({ c, player = true }: { c: CaptureLogRow; player?: boolean }) {
  const d = (c.decision ?? {}) as {
    app?: { name: string } | null;
    appProbabilities?: Record<string, number>;
    target?: { label: string } | null;
    targetProbabilities?: Record<string, number>;
  };
  return (
    <div className="space-y-4">
      {c.status === "needs_confirmation" && <HeldEntry id={c.id} />}
      {/* A held entry's confirm card already shows "Which app", as the picker. */}
      {c.status !== "needs_confirmation" && <Distribution title="Which app" probabilities={d.appProbabilities} chosen={d.app?.name ?? null} />}
      {c.status !== "needs_confirmation" && <Distribution title="Which table" probabilities={d.targetProbabilities} chosen={d.target?.label ?? null} />}
      {player && hasRecording(c) ? <MiniPlayer src={`/api/captures/${c.id}/audio`} /> : null}
    </div>
  );
}

/**
 * A held entry's confirm card (CaptureResult): its rows, editable, Save / Discard, and when the pipeline offered two
 * tables a one-tap switch between them. Loaded on open from GET /api/captures/:id, which also carries the suggested
 * tables' fields. Saving or discarding refreshes the list.
 */
function HeldEntry({ id }: { id: string }) {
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
 * An entry on a phone, as a bottom sheet (Vaul, like the app editor): what was heard and where it went, then the
 * distributions scrolling in the middle, and the player pinned at the foot within thumb reach.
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
              <div className="min-h-0 flex-1 overflow-y-auto border-t border-line px-5 py-4">
                <EntryDetails c={c} player={false} />
              </div>
              {hasRecording(c) && (
                <div className="shrink-0 px-5 pt-1 pb-[max(1rem,env(safe-area-inset-bottom))]">
                  <MiniPlayer src={`/api/captures/${c.id}/audio`} />
                </div>
              )}
            </>
          )}
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

/** Where an entry ended up, as its row and its sheet say it. Nothing for one that was not saved: its icon says so. */
function outcomeOf(c: CaptureLogRow) {
  if (c.status === "failed") return "";
  const filed = c.appName ? `${c.appName}${c.collectionLabel ? ` › ${c.collectionLabel}` : ""}` : null;
  const status = STATUS[c.status] ?? STATUS.failed;
  return c.status === "saved" || c.status === "confirmed" ? (filed ? `Saved to ${filed}` : "Saved") : status.text;
}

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
 * The visit's start becomes "seen" when the page is left. React's development double-mount runs the cleanup at once,
 * so the write waits a tick and a remount cancels it; only a real unmount (or closing the tab) lands.
 */
let pendingSeen: ReturnType<typeof setTimeout> | undefined;

function useMarkSeenOnLeave() {
  useEffect(() => {
    clearTimeout(pendingSeen);
    const start = String(Date.now());
    const onHide = () => writeStored("local", SEEN_KEY, start);
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      pendingSeen = setTimeout(onHide, 0);
    };
  }, []);
}

export function LogsFeed({ initial, now, entry = null }: { initial: CaptureLogPage; now: string; entry?: string | null }) {
  const [open, setOpen] = useState<string | null>(entry);
  const [opened, setOpened] = useState<Set<string>>(() => new Set(entry ? [entry] : []));
  // Another entry asked for (a sidebar row tapped while this page is open): open that one instead.
  const [asked, setAsked] = useState(entry);
  if (entry !== asked) {
    setAsked(entry);
    if (entry) {
      setOpen(entry);
      setOpened((s) => new Set(s).add(entry));
    }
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

  // undefined until the browser has been read (and on the server): no dots rather than every dot.
  const stored = useStoredValue("local", SEEN_KEY);
  const seenAt = stored === undefined ? Infinity : Number(stored ?? 0);
  const unread = (c: CaptureLogRow) => new Date(c.createdAt).getTime() > seenAt && !opened.has(c.id);
  const anyUnread = rows.some(unread);
  useMarkSeenOnLeave();
  useLiveCaptures(rows.some((c) => c.status === "processing"));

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
    setOpened((s) => new Set(s).add(id));
  }

  const phone = usePhone();
  const sheet = phone ? (rows.find((c) => c.id === open) ?? null) : null;
  const waiting = rows.filter((c) => c.status === "needs_confirmation").length;
  const today = new Date(now);

  if (rows.length === 0) return <NothingYet>Everything you say or type will be listed here. Hold the record button and talk.</NothingYet>;

  return (
    <div className="space-y-6">
      <div className="flex min-h-9 items-center justify-between gap-3">
        <p className="text-sm text-ink-3">{anyUnread ? "New since your last visit" : "All caught up"}</p>
        <Button size="sm" variant="ghost" disabled={!anyUnread} onClick={() => writeStored("local", SEEN_KEY, String(Date.now()))}>
          Mark all read
        </Button>
      </div>

      {waiting > 0 && (
        <div role="status" className="surface-muted flex items-center gap-3 px-4 py-3.5">
          <Mark icon={Alert02Icon} tone="text-warn" label="Needs confirming" box="h-6 w-6" />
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
