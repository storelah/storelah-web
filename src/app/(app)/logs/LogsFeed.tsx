"use client";

/**
 * The Logs page's list of what was said or typed, laid out like a phone's notifications: grouped by day, one row per
 * entry with a tile tinted by its outcome, an unread dot for entries that arrived since the last visit, and
 * "Mark all read". A row opens in place to the recording and the details stored with it (the same Details as the
 * app's Recordings view).
 *
 * "Read" is per browser: the moment of the previous visit is kept in localStorage. It moves forward when the person
 * leaves the page (so what is new stays marked while they look) or at once with "Mark all read".
 */
import { useEffect, useState } from "react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { Alert02Icon, ArrowDown01Icon, Cancel01Icon, Mic01Icon, TextFontIcon } from "@hugeicons/core-free-icons";
import { AppIcon } from "@/components/AppIcon";
import { STATUS } from "@/components/CaptureLog";
import { appIconOf } from "@/lib/app-icons";
import { Button, Empty, cx } from "@/components/ui";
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

function Lead({ c }: { c: CaptureLogRow }) {
  const status = STATUS[c.status] ?? STATUS.failed;
  if (c.status === "failed") return <Mark icon={Cancel01Icon} tone="text-bad" label="Not saved" />;
  if (c.status === "needs_confirmation") return <Mark icon={Alert02Icon} tone="text-warn" label="Needs confirming" />;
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
 * An opened entry, kept to what the row does not already say: how sure the model was, and the recording. The time is
 * in the row's meta line and the day in its group header, so neither is repeated here.
 */
function EntryDetails({ c }: { c: CaptureLogRow }) {
  return (
    <div className="space-y-3">
      <p className="text-xs">
        <span className="text-ink-3">Confidence</span> <span className="font-medium text-ink-2">{Math.round(c.confidence * 100)}%</span>
      </p>
      {c.kind === "voice" && c.mediaKey ? <MiniPlayer src={`/api/captures/${c.id}/audio`} /> : null}
    </div>
  );
}

const SEEN_KEY = "logs:seen-at";

/** Tile colours by outcome: green saved, amber waiting on the person, red not saved, grey set aside. */
const TONE: Record<string, string> = {
  saved: "bg-ok/12 text-ok",
  confirmed: "bg-ok/12 text-ok",
  needs_confirmation: "bg-warn/14 text-warn",
  failed: "bg-bad/10 text-bad",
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

export function LogsFeed({ initial, now }: { initial: CaptureLogPage; now: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const [opened, setOpened] = useState<Set<string>>(() => new Set());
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

  const waiting = rows.filter((c) => c.status === "needs_confirmation").length;
  const today = new Date(now);

  if (rows.length === 0) return <Empty>Nothing said yet. Hold the record button and talk.</Empty>;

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
            const expanded = open === c.id;
            const filed = c.appName ? `${c.appName}${c.collectionLabel ? ` › ${c.collectionLabel}` : ""}` : null;
            const status = STATUS[c.status] ?? STATUS.failed;
            const outcome = c.status === "saved" || c.status === "confirmed" ? (filed ? `Saved to ${filed}` : "Saved") : status.text;
            return (
              <li key={c.id}>
                <Row
                  as="button"
                  onClick={() => toggle(c.id)}
                  expanded={expanded}
                  unread={unread(c)}
                  tile={<Lead c={c} />}
                  title={c.transcript ? `“${c.transcript}”` : <em className="text-ink-3">Nothing heard</em>}
                  meta={`${timeOfDay(c.createdAt)} · ${outcome}`}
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
