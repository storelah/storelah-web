/**
 * The browser side of a capture, from the moment it is recorded or typed until its result is known. One instance per
 * page (module state), read by the record button (CaptureDock) through useSyncExternalStore.
 *
 *   submit ─▶ outbox (IndexedDB) ─▶ card "sending" at once ─▶ POST /api/capture (retried; keepalive when small)
 *          ─▶ 202 { captureId } ─▶ card "thinking" ─▶ follow it: pushed by GET /api/captures/:id/events (Server-Sent
 *             Events), or polled at GET /api/captures/:id when the stream is unavailable or silent
 *          ─▶ "routed": card "filed" at once (it flies into its app) while the server fills it in
 *          ─▶ final: "filed" | "failed" ─▶ removed from the outbox, the page's data refreshed
 *
 * Each update carries the job's current step (`stage`: transcribing, understanding, filing, routed, extracting, saving)
 * and what it names (`stageDetail`: the table, and from routed on the app's slug and the table's id), which the card
 * shows in words (src/lib/audio/capture-stage.ts), and the transcript as soon as speech-to-text has returned it.
 *
 * "Routed" means a table won with confidence: the entry goes there whatever happens next, so the card says "Saved to
 * <App>" and bins it straight away, and the app's table shows it as a muted "Filling in…" row (`pending`) until the
 * real save lands. The capture is still followed to its end: the outbox item is deleted and the page refreshed only
 * then, and should it end held or failed after all (its details could not be filled in) a quiet card says so.
 *
 * Nothing waits on the network before the person can record again. `resume()` (on load, when the connection returns,
 * when the tab becomes visible) picks up whatever the outbox still holds: entries never sent (the tab closed during
 * the upload, or the browser was offline) are sent; entries sent but not yet seen finished get a card again, which
 * shows their result: that is how captures that finished while the person was away are reported.
 *
 * Every change of a capture's server state also fires a `capture:changed` window event, which the Logs page listens
 * to so its list refreshes; on a final state its `detail.final` is true and the record button refreshes the page.
 */
import type { CaptureResponse } from "@/components/CaptureResult";
import type { CaptureStep, StageDetail } from "./capture-stage";
import { afterUpload, canKeepalive, classify, due, expired, heldBack, isFinal, isHeldBack, LEASE_MS, newItem, newKey, pollDelay, type NewEntry, type OutboxItem } from "./outbox-core";
import { allItems, deleteItem, putItem, registerOutboxWorker, requestBackgroundSync, updateItem } from "./outbox";

export type CaptureCard = {
  key: string;
  kind: "voice" | "text";
  /** What was said, as the speech-to-text model heard it (empty until the server has it), or what was typed. */
  heard: string;
  state: "sending" | "thinking" | "filed" | "failed";
  /** The server's id once accepted. */
  captureId?: string;
  /** The step the server is on while it is "thinking" (GET /api/captures/:id `stage`); null before the first one. */
  stage?: CaptureStep | null;
  /** The table and app that step is filing in or saving to (GET /api/captures/:id `stageDetail`), when it names one. */
  stageDetail?: StageDetail | null;
  /**
   * Why a "sending" card is waiting: no connection (retrying), over the per-user rate limit (sent again after the
   * server's Retry-After; `error` says how long), or signed out (sent when the app is next opened).
   */
  waiting?: "offline" | "limited" | "signed-out";
  result?: CaptureResponse;
  error?: string;
  /**
   * The pipeline was not sure where it goes (needs_confirmation): not saved yet. The record button opens a drawer to
   * settle it with the voice agent (HeldCaptureDrawer); `recheck` then shows how it ended.
   */
  held?: boolean;
  /** When it was recorded (ms); a card for an entry that finished while away says so. */
  createdAt: number;
  /** Shown as filed at "routed", before the save itself: the final state still decides how it ends. */
  routed?: boolean;
  /** Reported on a later visit rather than live. */
  late?: boolean;
};

export const CAPTURE_CHANGED = "capture:changed";
/** `capture:changed`'s detail: `final` when a capture reached its outcome (the page's data changed). */
export type CaptureChangedDetail = { final: boolean };

/** An entry routed into a table and not saved yet, shown there as a muted row being filled in (TableComponent). */
export type PendingRow = { captureId: string; collectionId: string; heard: string };

/** What a card says when an entry it had already shown as saved could not be filled in after all. */
export const UNFILLED_NOTICE = "Couldn't fill in the details — check Logs.";

let cards: CaptureCard[] = [];
let pending: PendingRow[] = [];
const listeners = new Set<() => void>();
const uploading = new Set<string>();
/** Captures being followed (by key; and their capture ids): one follower per capture, whichever way it follows. */
const following = new Set<string>();
const followingIds = new Set<string>();
/**
 * Event streams open in this tab, the record button's and the lists' (useLiveCaptures) together; past MAX_STREAMS a
 * capture is polled instead. Browsers allow ~6 connections per host on HTTP/1.1, across tabs, and page loads and
 * uploads need some of them.
 */
let streams = 0;
const MAX_STREAMS = 3;

/** A stream that has said nothing for this long (not even the state it sends on connect) is given up for polling. */
const STREAM_SILENCE_MS = 3_000;

/**
 * Follows one capture over GET /api/captures/:id/events on one of this tab's stream slots, for the record button and
 * the lists alike: each message's data goes to `message`; `giveUp` is called once (the stream closed and its slot given
 * back) when the stream failed for good (an error status: a 404 or a sign-out shows as that, and the poll then says
 * what it was) or said nothing for STREAM_SILENCE_MS (after connecting, or while EventSource retries a dropped
 * connection), so the caller polls instead. Returns the close (no `giveUp` after it), or null when there is no
 * EventSource or no free slot (poll instead).
 */
export function openCaptureStream(id: string, on: { message: (data: string) => void; giveUp: () => void }): (() => void) | null {
  if (typeof EventSource === "undefined" || streams >= MAX_STREAMS) return null;
  streams++;
  const es = new EventSource(`/api/captures/${id}/events`);
  let open = true;
  let silence: ReturnType<typeof setTimeout> | undefined;
  const close = () => {
    if (!open) return;
    open = false;
    clearTimeout(silence);
    es.close();
    streams = Math.max(0, streams - 1);
  };
  const giveUp = () => {
    if (!open) return;
    close();
    on.giveUp();
  };
  const watch = () => {
    clearTimeout(silence);
    silence = setTimeout(giveUp, STREAM_SILENCE_MS);
  };
  watch();
  es.onmessage = (e) => {
    clearTimeout(silence);
    on.message(e.data as string);
  };
  // Closed for good: give up. Otherwise it is reconnecting: give it a moment.
  es.onerror = () => (es.readyState === EventSource.CLOSED ? giveUp() : watch());
  return close;
}
let started = false;

/** Every change replaces the array, so useSyncExternalStore sees a new snapshot and never a mutated old one. */
function emit() {
  listeners.forEach((l) => l());
}
function setCard(key: string, next: Partial<CaptureCard> & Pick<CaptureCard, "kind" | "createdAt">) {
  cards = cards.some((c) => c.key === key) ? cards.map((c) => (c.key === key ? { ...c, ...next } : c)) : [...cards, { key, heard: "", state: "sending", ...next }];
  emit();
}
const announce = (final = false) =>
  typeof window !== "undefined" && window.dispatchEvent(new CustomEvent<CaptureChangedDetail>(CAPTURE_CHANGED, { detail: { final } }));
function setPending(next: PendingRow[]) {
  pending = next;
  emit();
}

export const captureQueue = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  snapshot: () => cards,
  serverSnapshot: () => EMPTY,
  /** Entries routed into a table and still being filled in (same subscribe). */
  pending: () => pending,
  serverPending: () => NO_PENDING,
  dismiss(key: string) {
    cards = cards.filter((c) => c.key !== key);
    emit();
  },

  /** Reads a card's capture again and shows its outcome: a held capture settled in the drawer becomes filed. */
  async recheck(key: string) {
    const card = cards.find((c) => c.key === key);
    if (!card?.captureId) return;
    const res = await fetch(`/api/captures/${card.captureId}`, { cache: "no-store" }).catch(() => null);
    if (!res?.ok) return;
    const view = (await res.json()) as CaptureResponse;
    if (isFinal(view.capture.status)) settle(key, card.kind, card.createdAt, card.captureId, view);
  },

  /** Records an entry in the outbox and starts sending it. Returns at once; the card appears immediately. */
  async submit(entry: { kind: "voice"; audio: Blob; appId?: string } | { kind: "text"; text: string; appId?: string }) {
    const now = Date.now();
    const key = newKey((n) => crypto.getRandomValues(new Uint8Array(n)));
    setCard(key, { kind: entry.kind, createdAt: now, heard: entry.kind === "text" ? entry.text : "", state: "sending" });
    const body: NewEntry = entry.kind === "voice" ? { kind: "voice", audio: await entry.audio.arrayBuffer(), mime: entry.audio.type || "audio/wav", appId: entry.appId } : entry;
    // Leased from the start, so a Background Sync woken by the registration below waits for this page's upload.
    const item = { ...newItem(body, key, now), leaseUntil: now + LEASE_MS };
    // Stored before anything is sent: from here on, closing the tab cannot lose it.
    await putItem(item);
    void requestBackgroundSync();
    void upload(item);
  },

  /** Sends what is unsent and follows what is unfinished. Safe to call often (load, online, visible). */
  async resume() {
    if (typeof window === "undefined") return;
    if (!started) {
      started = true;
      void registerOutboxWorker();
      window.addEventListener("online", () => void captureQueue.resume());
      document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void captureQueue.resume());
    }
    const now = Date.now();
    const items = await allItems();
    for (const item of items) {
      if (expired(item, now)) {
        await deleteItem(item.key);
        continue;
      }
      const shown = cards.some((c) => c.key === item.key);
      if (item.state === "rejected") {
        if (!shown) setCard(item.key, { kind: item.kind, createdAt: item.createdAt, heard: item.text ?? "", state: "failed", error: item.error, late: true });
        await deleteItem(item.key);
      } else if (item.state === "uploaded" && item.captureId) {
        // Already followed here: its follower reports it (a routed card has flown away while the save is still pending).
        if (following.has(item.key)) continue;
        if (!shown) setCard(item.key, { kind: item.kind, createdAt: item.createdAt, heard: item.text ?? "", state: "thinking", late: true, captureId: item.captureId });
        void follow(item.key, item.captureId, item.kind, item.createdAt);
      }
    }
    // Unsent entries go now, whatever retry delay they were waiting out: this is a fresh chance. Not those the server
    // asked to wait (Retry-After on a 429): they go once that has passed (upload waits it out).
    for (const item of due(items, now, true)) {
      if (expired(item, now)) continue;
      if (!cards.some((c) => c.key === item.key)) setCard(item.key, { kind: item.kind, createdAt: item.createdAt, heard: item.text ?? "", state: "sending", late: true });
      void upload(item);
    }
    for (const item of heldBack(items, now)) {
      if (expired(item, now) || uploading.has(item.key)) continue;
      if (!cards.some((c) => c.key === item.key)) setCard(item.key, { kind: item.kind, createdAt: item.createdAt, heard: item.text ?? "", state: "sending", waiting: "limited", error: item.error, late: true });
      void upload(item);
    }
  },
};

const EMPTY: CaptureCard[] = [];
const NO_PENDING: PendingRow[] = [];

/** Sends one outbox item until it is accepted or rejected (or the person is signed out). One sender per item per page. */
async function upload(initial: OutboxItem) {
  if (uploading.has(initial.key)) return;
  uploading.add(initial.key);
  try {
    let item = initial;
    for (;;) {
      // Inside the server's Retry-After: wait it out first (coming back online does not end it).
      while (isHeldBack(item, Date.now())) await waitFor((item.limitedUntil ?? 0) - Date.now());
      // Claim it for a while so the service worker leaves it alone; give up if someone else finished it meanwhile.
      const leased = await updateItem(item.key, (cur) => (cur.state === "pending" ? { ...cur, leaseUntil: Date.now() + LEASE_MS } : null));
      if (leased && leased.state !== "pending") {
        if (leased.state === "uploaded" && leased.captureId) {
          setCard(item.key, { kind: item.kind, createdAt: item.createdAt, state: "thinking", waiting: undefined, captureId: leased.captureId });
          void follow(item.key, leased.captureId, item.kind, item.createdAt);
        }
        return;
      }
      if (leased) item = leased;

      const outcome = await send(item);
      const next = afterUpload(item, outcome, Date.now());
      if (outcome.kind === "accepted") {
        // The audio is on the server now; only the capture id is kept, to follow it.
        await updateItem(item.key, (cur) => (cur.state === "pending" ? next : null));
        setCard(item.key, { kind: item.kind, createdAt: item.createdAt, state: "thinking", waiting: undefined, captureId: outcome.captureId });
        announce();
        void follow(item.key, outcome.captureId, item.kind, item.createdAt);
        return;
      }
      if (outcome.kind === "rejected") {
        await deleteItem(item.key);
        setCard(item.key, { kind: item.kind, createdAt: item.createdAt, state: "failed", error: outcome.reason, waiting: undefined });
        return;
      }
      await updateItem(item.key, (cur) => (cur.state === "pending" ? next : null));
      if (outcome.kind === "signed-out") {
        setCard(item.key, { kind: item.kind, createdAt: item.createdAt, state: "sending", waiting: "signed-out", error: outcome.reason });
        return; // kept; sent on the next open once signed in
      }
      setCard(item.key, { kind: item.kind, createdAt: item.createdAt, state: "sending", waiting: outcome.limited ? "limited" : "offline", error: outcome.reason });
      void requestBackgroundSync();
      await waitFor(next.nextAttemptAt - Date.now(), "online");
      item = next;
    }
  } finally {
    uploading.delete(initial.key);
  }
}

async function send(item: OutboxItem) {
  let body: FormData | string;
  if (item.kind === "voice") {
    const form = new FormData();
    form.append("audio", new Blob([item.audio ?? new ArrayBuffer(0)], { type: item.mime ?? "audio/wav" }), "capture.wav");
    if (item.appId) form.append("appId", item.appId);
    form.append("key", item.key);
    body = form;
  } else {
    body = JSON.stringify({ text: item.text, appId: item.appId, key: item.key });
  }
  try {
    const res = await fetch("/api/capture", {
      method: "POST",
      // The key also as a header: the server answers a resend of a stored entry before counting it against the
      // rate limit (src/app/api/capture/route.ts).
      headers: typeof body === "string" ? { "content-type": "application/json", "x-capture-key": item.key } : { "x-capture-key": item.key },
      body,
      // Small entries (every typed one, a second or two of audio) finish even if the page goes away mid-request.
      keepalive: canKeepalive(item),
    });
    const json = (await res.json().catch(() => null)) as { captureId?: unknown; error?: unknown } | null;
    return classify(res.status, json, res.headers.get("retry-after"));
  } catch {
    return classify(0, null);
  }
}

/**
 * Follows an accepted capture until it is no longer processing: pushed over Server-Sent Events while it can be, else
 * polled. Then shows its result and forgets the outbox item. One follower per capture.
 */
async function follow(key: string, captureId: string, kind: CaptureCard["kind"], createdAt: number) {
  if (following.has(key)) return;
  following.add(key);
  followingIds.add(captureId);
  try {
    if (await stream(key, captureId, kind, createdAt)) return;
    await poll(key, captureId, kind, createdAt);
  } finally {
    following.delete(key);
    followingIds.delete(captureId);
  }
}

/** This page's record button follows this capture (and announces its outcome): a list need not follow it too. */
export const isFollowing = (captureId: string) => followingIds.has(captureId);

/**
 * Follows a capture over its event stream (openCaptureStream). Resolves true once it reached its outcome, false to fall
 * back to polling: no stream to be had, or the stream gave up.
 */
function stream(key: string, captureId: string, kind: CaptureCard["kind"], createdAt: number): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    let busy = Promise.resolve();
    const end = (final: boolean) => {
      if (done) return;
      done = true;
      close?.();
      resolve(final);
    };
    const close = openCaptureStream(captureId, {
      message: (data) => {
        let view: CaptureResponse;
        try {
          view = JSON.parse(data) as CaptureResponse;
        } catch {
          return;
        }
        // Applied in order: a final view waits for the outbox write of the update before it.
        // A failed apply (the outbox write, say) leaves it to the poll, which applies the state again.
        busy = busy
          .then(async () => {
            if (!done && (await apply(key, captureId, kind, createdAt, view))) end(true);
          })
          .catch(() => end(false));
      },
      giveUp: () => end(false),
    });
    if (!close) end(false);
  });
}

/** Polls a capture until it is no longer processing (quick, then easing off; paused while the tab is hidden). */
async function poll(key: string, captureId: string, kind: CaptureCard["kind"], createdAt: number) {
  const begun = Date.now();
  for (;;) {
    await whenVisible();
    let res: Response;
    try {
      res = await fetch(`/api/captures/${captureId}`, { cache: "no-store" });
    } catch {
      await waitFor(pollDelay(Date.now() - begun), "online");
      continue;
    }
    if (res.status === 404) {
      await deleteItem(key);
      forgetPending(captureId);
      setCard(key, { kind, createdAt, state: "failed", error: "This entry is no longer there." });
      return;
    }
    if (res.status === 401 || res.status === 403) return; // signed out: picked up again on the next open
    if (res.ok && (await apply(key, captureId, kind, createdAt, (await res.json()) as CaptureResponse))) return;
    await waitFor(pollDelay(Date.now() - begun, !cards.find((c) => c.key === key)?.late));
  }
}

/**
 * One state of a followed capture on its card. Final: the outbox item is deleted and the card settled (true). Routed:
 * the card turns filed at once, and the entry is listed as pending in its table. Otherwise the step and transcript.
 */
async function apply(key: string, captureId: string, kind: CaptureCard["kind"], createdAt: number, view: CaptureResponse): Promise<boolean> {
  const heard = view.capture.transcript;
  if (isFinal(view.capture.status)) {
    await deleteItem(key);
    settle(key, kind, createdAt, captureId, view);
    return true;
  }
  const card = cards.find((c) => c.key === key);
  const stage = view.stage ?? null;
  const stageDetail = view.stageDetail ?? null;
  const routedTo = isRouted(stage) ? (stageDetail?.collectionId ?? view.collection?.id ?? null) : null;
  if (routedTo && !pending.some((p) => p.captureId === captureId)) setPending([...pending, { captureId, collectionId: routedTo, heard }]);
  // Routed: shown as saved from now on (and binned), so the later steps change nothing on the card. Once it has flown
  // away (dismissed) it is not brought back.
  if (routedTo && card && !card.routed) {
    setCard(key, { kind, createdAt, heard: heard || card.heard, captureId, stage, stageDetail: { ...stageDetail, appSlug: stageDetail?.appSlug ?? view.collection?.appSlug }, state: "filed", routed: true });
    return false;
  }
  if (!card || card.routed) return false;
  const changed = stage !== (card.stage ?? null) || placeKey(stageDetail) !== placeKey(card.stageDetail);
  if (heard || changed) setCard(key, { kind, createdAt, heard, captureId, stage, stageDetail });
  return false;
}

/** The steps from which an entry is in its table for good: routed, then the filling in and the save. */
const isRouted = (stage: CaptureStep | null) => stage === "routed" || stage === "extracting" || stage === "saving";

const placeKey = (d: StageDetail | null | undefined) => `${d?.app ?? ""}|${d?.table ?? ""}`;

function forgetPending(captureId: string) {
  if (pending.some((p) => p.captureId === captureId)) setPending(pending.filter((p) => p.captureId !== captureId));
}

/**
 * A capture's final state on its card. A routed card was already shown as saved: when it saved there, nothing changes
 * on it (it may have flown away already, and is not brought back). Any other ending of a routed entry (held for its
 * details, `decision.unfilled`; a retry that saved it in another table, ended unsure of the app, or failed) gets a card
 * of its own under a new key, since the routed one may be mid-flight (it still flies and goes). A card never shown as
 * routed settles in place. An entry held for its details says so quietly (UNFILLED_NOTICE); one held for its app opens
 * the held drawer as usual.
 */
function settle(key: string, kind: CaptureCard["kind"], createdAt: number, captureId: string, view: CaptureResponse) {
  const status = view.capture.status as string;
  const heard = view.capture.transcript;
  const filed = status === "saved" || status === "confirmed";
  const card = cards.find((c) => c.key === key);
  const routedTo = pending.find((p) => p.captureId === captureId)?.collectionId ?? card?.stageDetail?.collectionId ?? null;
  const wasRouted = !!routedTo || !!card?.routed;
  forgetPending(captureId);
  // Saved where the card said (a retry decides afresh, and may have saved it elsewhere: that gets a card of its own).
  if (filed && wasRouted && (!routedTo || view.collection?.id === routedTo)) {
    if (card) setCard(key, { kind, createdAt, heard, captureId, result: view, state: "filed" });
    announce(true);
    return;
  }
  // A card already shown as saved (routed) may be mid-flight or gone: any other ending gets a card of its own. A card
  // that never got that far (the stream's first message was already the outcome, say) settles in place.
  const at = wasRouted ? `${key}:final` : key;
  // Held for its details after routing (`decision.unfilled`): a quiet notice, filled in from Logs.
  const unfilled = status === "needs_confirmation" && !!(view.capture.decision as { unfilled?: string }).unfilled;
  // Held (the pipeline was not sure where it goes): not saved yet, and the Logs page is where it is confirmed.
  const held = status === "needs_confirmation" && !unfilled ? "Not sure where this goes: confirm it in Logs." : null;
  const error = filed ? undefined : unfilled ? UNFILLED_NOTICE : (held ?? view.capture.error ?? "This was not saved.");
  setCard(at, { kind, createdAt, heard, captureId, stage: null, stageDetail: null, state: filed ? "filed" : "failed", held: !!held, result: view, error });
  announce(true);
}

/** Waits `ms`, or less if `event` fires on window first. */
function waitFor(ms: number, event?: "online"): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      if (event) window.removeEventListener(event, done);
      resolve();
    };
    const timer = setTimeout(done, Math.max(0, ms));
    if (event) window.addEventListener(event, done, { once: true });
  });
}

/** Resolves at once while the tab is visible, otherwise when it becomes visible again: no polling in the background. */
function whenVisible(): Promise<void> {
  if (document.visibilityState === "visible") return Promise.resolve();
  return new Promise((resolve) => {
    const on = () => {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", on);
      resolve();
    };
    document.addEventListener("visibilitychange", on);
  });
}
