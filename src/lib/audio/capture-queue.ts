/**
 * The browser side of a capture, from the moment it is recorded or typed until its result is known. One instance per
 * page (module state), read by the record button (CaptureDock) through useSyncExternalStore.
 *
 *   submit ─▶ outbox (IndexedDB) ─▶ card "sending" at once ─▶ POST /api/capture (retried; keepalive when small)
 *          ─▶ 202 { captureId } ─▶ card "thinking" ─▶ poll GET /api/captures/:id (quick, then easing off; paused while
 *             the tab is hidden) ─▶ "filed" | "failed" ─▶ removed from the outbox
 *
 * Each poll also carries the job's current step (`stage`: transcribing, understanding, filing, extracting, saving) and
 * what it names (`stageDetail`: the table), which the card shows in words (src/lib/audio/capture-stage.ts), and the
 * transcript as soon as speech-to-text has returned it.
 *
 * Nothing waits on the network before the person can record again. `resume()` (on load, when the connection returns,
 * when the tab becomes visible) picks up whatever the outbox still holds: entries never sent (the tab closed during
 * the upload, or the browser was offline) are sent; entries sent but not yet seen finished get a card again, which
 * shows their result: that is how captures that finished while the person was away are reported.
 *
 * Every change of a capture's server state also fires a `capture:changed` window event, which the Logs page listens
 * to so its list refreshes.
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
  /** Reported on a later visit rather than live. */
  late?: boolean;
};

export const CAPTURE_CHANGED = "capture:changed";

let cards: CaptureCard[] = [];
const listeners = new Set<() => void>();
const uploading = new Set<string>();
const polling = new Set<string>();
let started = false;

/** Every change replaces the array, so useSyncExternalStore sees a new snapshot and never a mutated old one. */
function emit() {
  listeners.forEach((l) => l());
}
function setCard(key: string, next: Partial<CaptureCard> & Pick<CaptureCard, "kind" | "createdAt">) {
  cards = cards.some((c) => c.key === key) ? cards.map((c) => (c.key === key ? { ...c, ...next } : c)) : [...cards, { key, heard: "", state: "sending", ...next }];
  emit();
}
const announce = () => typeof window !== "undefined" && window.dispatchEvent(new Event(CAPTURE_CHANGED));

export const captureQueue = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  snapshot: () => cards,
  serverSnapshot: () => EMPTY,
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
        if (!shown) setCard(item.key, { kind: item.kind, createdAt: item.createdAt, heard: item.text ?? "", state: "thinking", late: true, captureId: item.captureId });
        void poll(item.key, item.captureId, item.kind, item.createdAt);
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
          void poll(item.key, leased.captureId, item.kind, item.createdAt);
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
        void poll(item.key, outcome.captureId, item.kind, item.createdAt);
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

/** Follows an accepted capture until it is no longer processing, then shows its result and forgets the outbox item. */
async function poll(key: string, captureId: string, kind: CaptureCard["kind"], createdAt: number) {
  if (polling.has(key)) return;
  polling.add(key);
  const begun = Date.now();
  try {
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
        setCard(key, { kind, createdAt, state: "failed", error: "This entry is no longer there." });
        return;
      }
      if (res.status === 401 || res.status === 403) return; // signed out: picked up again on the next open
      if (res.ok) {
        const view = (await res.json()) as CaptureResponse;
        const heard = view.capture.transcript;
        if (isFinal(view.capture.status)) {
          await deleteItem(key);
          settle(key, kind, createdAt, captureId, view);
          return;
        }
        const card = cards.find((c) => c.key === key);
        const stage = view.stage ?? null;
        const stageDetail = view.stageDetail ?? null;
        const changed = stage !== (card?.stage ?? null) || placeKey(stageDetail) !== placeKey(card?.stageDetail);
        if (heard || changed) setCard(key, { kind, createdAt, heard, captureId, stage, stageDetail });
      }
      await waitFor(pollDelay(Date.now() - begun, !cards.find((c) => c.key === key)?.late));
    }
  } finally {
    polling.delete(key);
  }
}

const placeKey = (d: StageDetail | null | undefined) => `${d?.app ?? ""}|${d?.table ?? ""}`;

/** A capture's final state on its card. */
function settle(key: string, kind: CaptureCard["kind"], createdAt: number, captureId: string, view: CaptureResponse) {
  const status = view.capture.status as string;
  const heard = view.capture.transcript;
  const filed = status === "saved" || status === "confirmed";
  // Held (the pipeline was not sure where it goes): not saved yet, and the Logs page is where it is confirmed.
  const held = status === "needs_confirmation" ? "Not sure where this goes: confirm it in Logs." : null;
  setCard(key, { kind, createdAt, heard, captureId, stage: null, stageDetail: null, state: filed ? "filed" : "failed", held: !!held, result: view, error: filed ? undefined : (held ?? view.capture.error ?? "This was not saved.") });
  announce();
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
