/**
 * The capture queue: a capture from the moment it is recorded or typed until its result is known, with every platform
 * piece injected (the outbox store, the network, the event stream, the clock), so the web (src/lib/audio/capture-queue.ts)
 * and the Expo app run the same rules and the tests run them on a fake clock.
 *
 *   submit ─▶ outbox (store) ─▶ card "sending" at once ─▶ upload (retried; outbox-core decides what an answer means)
 *          ─▶ accepted { captureId } ─▶ card "thinking" ─▶ follow it: pushed over its event stream, or polled when the
 *             stream is unavailable or silent for STREAM_SILENCE_MS
 *          ─▶ "routed": still "thinking", its step in words, while the server fills it in (a pending row)
 *          ─▶ final: "filed" (saved: only now it says so and flies into its app) | "failed" ─▶ removed from the outbox,
 *             `emit({ final: true })`
 *
 * "failed" is any ending without a save; how it reads is its Notifications row's (unsavedOf in capture-stage.ts): waiting
 * on the person (`needs`, with NEEDS_NOTICE), discarded by them (`discarded`), or a real failure with the server's
 * reason. "Routed" means a table won with confidence: the table shows a muted "Saving…" row until the real save lands,
 * and the card keeps saying what the server is doing. It says saved only once the entry is saved, so a read that
 * fails or a capture held after routing never shows "Saved" first. `resume()` sends what
 * the outbox still holds and follows what was sent but not seen finished: that is how captures that finished while the
 * person was away are reported.
 */
import type { CaptureResponse, CaptureStep, StageDetail } from "../domain/dto";
import { heldReason } from "./held-reason";
import { afterUpload, classify, due, expired, heldBack, isFinal, isHeldBack, LEASE_MS, newItem, newKey, ownedBy, pollDelay, type NewEntry, type OutboxItem } from "./outbox-core";

export type CaptureCard = {
  key: string;
  kind: "voice" | "text";
  /** What was said, as the speech-to-text model heard it (empty until the server has it), or what was typed. */
  heard: string;
  state: "sending" | "thinking" | "filed" | "failed";
  /** The server's id once accepted. */
  captureId?: string;
  /** The step the server is on while it is "thinking"; null before the first one. */
  stage?: CaptureStep | null;
  /** The table and app that step is filing in or saving to, when it names one. */
  stageDetail?: StageDetail | null;
  /** Why a "sending" card is waiting: no connection, over the rate limit (`error` says how long), or signed out. */
  waiting?: "offline" | "limited" | "signed-out";
  /**
   * Waiting because the week's Entries quota is used up (the server's 429 said `quota`), not the minute's burst: the
   * phone draws these as one "Weekly limit reached" card, and only as they are refused (founder, 5 Dec).
   */
  quota?: true;
  result?: CaptureResponse;
  error?: string;
  /** The pipeline was not sure where it goes (needs_confirmation): not saved yet; settled in the held drawer. */
  held?: boolean;
  /**
   * Ended waiting on the person rather than failed (needs_confirmation): "choose" where to save it (`held`), or add
   * "details" its app could not fill in. Not saved yet, but not a failure: the card says so (unsavedOf).
   */
  needs?: "choose" | "details";
  /**
   * Ended discarded: the person threw it away (a held entry, in the held drawer or from Notifications). Not saved, by
   * their own choice, so not a failure either: the card says "Discarded", quietly (unsavedOf).
   */
  discarded?: boolean;
  /** When it was recorded (ms). */
  createdAt: number;
  /** Reported on a later visit rather than live. */
  late?: boolean;
  /** The entry it changes (a preview's "Edit by voice"): it changes that entry's values, never adds one. */
  recordId?: string;
};

export const CAPTURE_CHANGED = "capture:changed";
/** `capture:changed`'s detail: `final` when a capture reached its outcome (the page's data changed). */
export type CaptureChangedDetail = { final: boolean };

/** An entry routed into a table and not saved yet, shown there as a muted row being filled in. */
export type PendingRow = { captureId: string; collectionId: string; heard: string };

/** The note on a card that ended waiting on the person (`needs`): where to finish it. */
export const NEEDS_NOTICE = "It's waiting for you in Notifications.";

/** A stream that has said nothing for this long (not even the state it sends on connect) is given up for polling. */
export const STREAM_SILENCE_MS = 3_000;
/** Event streams open at once (the record button's and the lists' together); past it a capture is polled instead. */
export const MAX_STREAMS = 3;

/** An answer from the server: `status` 0 when there was none (no connection). */
export type UploadReply = { status: number; json: { captureId?: unknown; error?: unknown; quota?: unknown } | null; retryAfter?: string | null };
export type CaptureLook = { status: number; view: CaptureResponse | null };

export type CaptureQueueDeps = {
  store: {
    all(): Promise<OutboxItem[]>;
    put(item: OutboxItem): Promise<void>;
    update(key: string, fn: (item: OutboxItem) => OutboxItem | null): Promise<OutboxItem | null>;
    delete(key: string): Promise<void>;
  };
  transport: {
    /** POST the item (with its key as the idempotency key). May throw for no connection. */
    upload(item: OutboxItem): Promise<UploadReply>;
    /** GET the capture. May throw for no connection. */
    get(captureId: string): Promise<CaptureLook>;
  };
  /** Opens the capture's event stream: `error(closed)` on a drop (closed: for good). Null when there is none. */
  follow: { open(captureId: string, on: { message: (data: string) => void; error: (closed: boolean) => void }): (() => void) | null };
  emit(event: CaptureChangedDetail): void;
  clock: { now(): number; sleep(ms: number): Promise<void>; online(): Promise<void>; visible(): Promise<void> };
  randomBytes(n: number): Uint8Array;
  /** Asks the platform to send the outbox in the background (Background Sync); optional. */
  wake?(): void;
  /**
   * A capture reached its outcome (saved, held, failed, discarded), with the view and when it was made: the platform
   * attaches the device's position when its table keeps a place (../location.ts shouldLocate). Optional, never awaited.
   */
  settled?(captureId: string, view: CaptureResponse, createdAt: number): void;
};

/**
 * One account's view of an outbox that every account on the device shares (the web's IndexedDB): what it stores is
 * stamped with `userId` as its owner, and it reads back only that user's items (and any stored before owners were
 * recorded), so a queue never shows, sends or deletes another account's entries.
 */
export function ownedStore(store: CaptureQueueDeps["store"], userId: string): CaptureQueueDeps["store"] {
  return {
    all: async () => (await store.all()).filter((item) => ownedBy(item, userId)),
    put: (item) => store.put({ ...item, owner: userId }),
    async update(key, fn) {
      let mine = true;
      const next = await store.update(key, (cur) => ((mine = ownedBy(cur, userId)) ? fn(cur) : null));
      return mine ? next : null;
    },
    delete: store.delete,
  };
}

export type SubmitEntry =
  | { kind: "voice"; audio: { arrayBuffer(): Promise<ArrayBuffer>; type?: string }; appId?: string; recordId?: string }
  /** A recording already in a file (the phone app): the outbox keeps the file, never its bytes. */
  | { kind: "voice"; file: { uri: string; type?: string }; appId?: string; recordId?: string }
  | { kind: "text"; text: string; appId?: string; recordId?: string };

type Kind = CaptureCard["kind"];

/** A voice entry as the outbox keeps it: the bytes themselves (web), or the file they are in (phone). */
async function voiceEntry(entry: Extract<SubmitEntry, { kind: "voice" }>): Promise<NewEntry> {
  const aimed = entry.recordId ? { recordId: entry.recordId } : {};
  if ("file" in entry) return { kind: "voice", audioUri: entry.file.uri, mime: entry.file.type || "audio/wav", appId: entry.appId, ...aimed };
  return { kind: "voice", audio: await entry.audio.arrayBuffer(), mime: entry.audio.type || "audio/wav", appId: entry.appId, ...aimed };
}
const EMPTY: CaptureCard[] = [];
/** The entry an outbox item changes, onto its card (a card shown again after the app was closed). */
const aimedAt = (item: Pick<OutboxItem, "recordId">) => (item.recordId ? { recordId: item.recordId } : {});
const NO_PENDING: PendingRow[] = [];

/** The steps from which an entry is in its table for good: routed, then the filling in and the save. */
const isRouted = (stage: CaptureStep | null) => stage === "routed" || stage === "extracting" || stage === "saving";
const placeKey = (d: StageDetail | null | undefined) => `${d?.app ?? ""}|${d?.table ?? ""}`;

export function createCaptureQueue(deps: CaptureQueueDeps) {
  const { store, transport, clock } = deps;
  let cards: CaptureCard[] = [];
  let pending: PendingRow[] = [];
  const listeners = new Set<() => void>();
  const uploading = new Set<string>();
  /** Captures being followed (by key; and their capture ids): one follower per capture, whichever way it follows. */
  const following = new Set<string>();
  const followingIds = new Set<string>();
  let streams = 0;

  /** Every change replaces the array, so useSyncExternalStore sees a new snapshot and never a mutated old one. */
  const changed = () => listeners.forEach((l) => l());
  function setCard(key: string, next: Partial<CaptureCard> & Pick<CaptureCard, "kind" | "createdAt">) {
    cards = cards.some((c) => c.key === key) ? cards.map((c) => (c.key === key ? { ...c, ...next } : c)) : [...cards, { key, heard: "", state: "sending", ...next }];
    changed();
  }
  function setPending(next: PendingRow[]) {
    pending = next;
    changed();
  }
  const announce = (final = false) => deps.emit({ final });
  /** A capture with no card yet (one held back on an earlier visit: resume draws none for it) comes in as reported late. */
  const unseen = (key: string): { late?: true } => (cards.some((c) => c.key === key) ? {} : { late: true });
  const waitFor = (ms: number, online = false) => (online ? Promise.race([clock.sleep(Math.max(0, ms)), clock.online()]) : clock.sleep(Math.max(0, ms)));

  /**
   * Follows one capture's event stream on one of this queue's slots: each message's data goes to `message`; `giveUp` is
   * called once (the stream closed, its slot given back) when it failed for good or said nothing for STREAM_SILENCE_MS
   * (after connecting, or while it reconnects). Returns the close (no `giveUp` after it), or null: poll instead.
   */
  function openCaptureStream(id: string, on: { message: (data: string) => void; giveUp: () => void }): (() => void) | null {
    if (streams >= MAX_STREAMS) return null;
    let open = true;
    let silence = 0;
    let raw: (() => void) | null = null;
    const close = () => {
      if (!open) return;
      open = false;
      silence++;
      raw?.();
      streams = Math.max(0, streams - 1);
    };
    const giveUp = () => {
      if (!open) return;
      close();
      on.giveUp();
    };
    const watch = () => {
      const at = ++silence;
      void clock.sleep(STREAM_SILENCE_MS).then(() => at === silence && giveUp());
    };
    streams++;
    raw = deps.follow.open(id, {
      message: (data) => {
        if (!open) return;
        silence++;
        on.message(data);
      },
      // Closed for good: give up. Otherwise it is reconnecting: give it a moment.
      error: (closed) => (closed ? giveUp() : open && watch()),
    });
    if (!raw) {
      streams--;
      return null;
    }
    watch();
    return close;
  }

  /** Sends one outbox item until it is accepted or rejected (or the person is signed out). One sender per item. */
  async function upload(initial: OutboxItem) {
    if (uploading.has(initial.key)) return;
    uploading.add(initial.key);
    try {
      let item = initial;
      for (;;) {
        // Inside the server's Retry-After: wait it out first (coming back online does not end it).
        while (isHeldBack(item, clock.now())) await waitFor((item.limitedUntil ?? 0) - clock.now());
        // Claim it for a while so a background sender leaves it alone; give up if someone else finished it meanwhile.
        const leased = await store.update(item.key, (cur) => (cur.state === "pending" ? { ...cur, leaseUntil: clock.now() + LEASE_MS } : null));
        if (leased && leased.state !== "pending") {
          if (leased.state === "uploaded" && leased.captureId) {
            setCard(item.key, { kind: item.kind, createdAt: item.createdAt, state: "thinking", waiting: undefined, quota: undefined, captureId: leased.captureId, ...unseen(item.key) });
            void follow(item.key, leased.captureId, item.kind, item.createdAt);
          }
          return;
        }
        if (leased) item = leased;

        const reply = await transport.upload(item).catch((): UploadReply => ({ status: 0, json: null }));
        const outcome = classify(reply.status, reply.json, reply.retryAfter);
        const next = afterUpload(item, outcome, clock.now());
        if (outcome.kind === "accepted") {
          // The audio is on the server now; only the capture id is kept, to follow it.
          await store.update(item.key, (cur) => (cur.state === "pending" ? next : null));
          setCard(item.key, { kind: item.kind, createdAt: item.createdAt, state: "thinking", waiting: undefined, quota: undefined, captureId: outcome.captureId, ...unseen(item.key) });
          announce();
          void follow(item.key, outcome.captureId, item.kind, item.createdAt);
          return;
        }
        if (outcome.kind === "rejected") {
          await store.delete(item.key);
          setCard(item.key, { kind: item.kind, createdAt: item.createdAt, state: "failed", error: outcome.reason, waiting: undefined });
          return;
        }
        await store.update(item.key, (cur) => (cur.state === "pending" ? next : null));
        if (outcome.kind === "signed-out") {
          setCard(item.key, { kind: item.kind, createdAt: item.createdAt, state: "sending", waiting: "signed-out", error: outcome.reason });
          return; // kept; sent on the next open once signed in
        }
        setCard(item.key, { kind: item.kind, createdAt: item.createdAt, state: "sending", waiting: outcome.limited ? "limited" : "offline", quota: outcome.quota, error: outcome.reason });
        deps.wake?.();
        await waitFor(next.nextAttemptAt - clock.now(), true);
        item = next;
      }
    } finally {
      uploading.delete(initial.key);
    }
  }

  /** Follows an accepted capture until it is no longer processing: streamed while it can be, else polled. */
  async function follow(key: string, captureId: string, kind: Kind, createdAt: number) {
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

  /** Resolves true once the stream brought the outcome, false to fall back to polling. */
  function stream(key: string, captureId: string, kind: Kind, createdAt: number): Promise<boolean> {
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
          // Applied in order; a failed apply (the outbox write, say) leaves it to the poll, which applies it again.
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

  /** Polls a capture until it is no longer processing (quick, then easing off; paused while not visible). */
  async function poll(key: string, captureId: string, kind: Kind, createdAt: number) {
    const begun = clock.now();
    for (;;) {
      await clock.visible();
      const res = await transport.get(captureId).catch((): CaptureLook => ({ status: 0, view: null }));
      if (res.status === 0) {
        await waitFor(pollDelay(clock.now() - begun), true);
        continue;
      }
      if (res.status === 404) {
        await store.delete(key);
        forgetPending(captureId);
        setCard(key, { kind, createdAt, state: "failed", held: false, needs: undefined, discarded: false, error: "This entry is no longer there." });
        return;
      }
      if (res.status === 401 || res.status === 403) return; // signed out: picked up again on the next open
      if (res.view && (await apply(key, captureId, kind, createdAt, res.view))) return;
      await waitFor(pollDelay(clock.now() - begun, !cards.find((c) => c.key === key)?.late));
    }
  }

  /** One state of a followed capture on its card. Final: outbox item deleted, card settled (true). Else its step. */
  async function apply(key: string, captureId: string, kind: Kind, createdAt: number, view: CaptureResponse): Promise<boolean> {
    const heard = view.capture.transcript;
    if (isFinal(view.capture.status)) {
      await store.delete(key);
      settle(key, kind, createdAt, captureId, view);
      return true;
    }
    const card = cards.find((c) => c.key === key);
    const stage = view.stage ?? null;
    const stageDetail = view.stageDetail ?? null;
    const routedTo = isRouted(stage) ? (stageDetail?.collectionId ?? view.collection?.id ?? null) : null;
    if (routedTo && !pending.some((p) => p.captureId === captureId)) setPending([...pending, { captureId, collectionId: routedTo, heard }]);
    // Once dismissed it is not brought back. Routed or not, it waits for the save to say saved.
    if (!card) return false;
    const moved = stage !== (card.stage ?? null) || placeKey(stageDetail) !== placeKey(card.stageDetail);
    if (heard || moved) setCard(key, { kind, createdAt, heard, captureId, stage, stageDetail });
    return false;
  }

  function forgetPending(captureId: string) {
    if (pending.some((p) => p.captureId === captureId)) setPending(pending.filter((p) => p.captureId !== captureId));
  }

  /**
   * A capture's final state, on its card. Saved: "filed", and only now. Held (for its app, or for details after routing) ends waiting on the person: `needs` and
   * NEEDS_NOTICE, and held for its app also opens the held drawer. Discarded (a held entry the person threw away, read
   * again by `recheck`) ends `discarded`, with nothing more to say. Only a real failure carries a reason: the server's.
   * Every ending sets all of these, so nothing of an earlier one (a held card settled later) stays on the card.
   */
  function settle(key: string, kind: Kind, createdAt: number, captureId: string, view: CaptureResponse) {
    const status = view.capture.status as string;
    const heard = view.capture.transcript;
    const filed = status === "saved" || status === "confirmed";
    const card = cards.find((c) => c.key === key);
    const routedTo = pending.find((p) => p.captureId === captureId)?.collectionId ?? card?.stageDetail?.collectionId ?? null;
    forgetPending(captureId);
    deps.settled?.(captureId, view, createdAt);
    const waiting = status === "needs_confirmation";
    // Classified as its Notifications row classifies it (heldReason): a hold on a known table for its details (one it
    // could not fill in, a number that reads two ways, the agent's question) is "details", anything else "choose".
    const c = view.capture;
    const missing = waiting && heldReason({ decision: c.decision, collectionId: c.collectionId ?? routedTo, entries: c.entries }).kind === "missing";
    const needs = waiting ? (missing ? "details" : "choose") : undefined;
    const discarded = status === "discarded";
    const error = filed || discarded ? undefined : waiting ? NEEDS_NOTICE : (view.capture.error ?? undefined);
    setCard(key, { kind, createdAt, heard, captureId, stage: null, stageDetail: null, state: filed ? "filed" : "failed", held: needs === "choose", needs, discarded, result: view, error });
    announce(true);
  }

  const queue = {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    snapshot: () => cards,
    serverSnapshot: () => EMPTY,
    /** Entries routed into a table and still being filled in (same subscribe). */
    pending: () => pending,
    serverPending: () => NO_PENDING,
    dismiss(key: string) {
      cards = cards.filter((c) => c.key !== key);
      changed();
    },

    /** Reads a card's capture again and shows its outcome: a held capture settled in the drawer becomes filed. */
    async recheck(key: string) {
      const card = cards.find((c) => c.key === key);
      if (!card?.captureId) return;
      const res = await transport.get(card.captureId).catch(() => null);
      if (!res?.view || res.status < 200 || res.status >= 300) return;
      if (isFinal(res.view.capture.status)) settle(key, card.kind, card.createdAt, card.captureId, res.view);
    },

    /** Records an entry in the outbox and starts sending it. The card appears at once. */
    async submit(entry: SubmitEntry) {
      const now = clock.now();
      const key = newKey(deps.randomBytes);
      setCard(key, { kind: entry.kind, createdAt: now, heard: entry.kind === "text" ? entry.text : "", state: "sending", ...(entry.recordId ? { recordId: entry.recordId } : {}) });
      const body: NewEntry = entry.kind === "text" ? entry : await voiceEntry(entry);
      // Leased from the start, so a background sender woken below waits for this upload.
      const item = { ...newItem(body, key, now), leaseUntil: now + LEASE_MS };
      // Stored before anything is sent: from here on, closing the app cannot lose it.
      await store.put(item);
      deps.wake?.();
      void upload(item);
    },

    /** Sends what is unsent and follows what is unfinished. Safe to call often (load, online, visible). */
    async resume() {
      const now = clock.now();
      const items = await store.all();
      for (const item of items) {
        if (expired(item, now)) {
          await store.delete(item.key);
          continue;
        }
        const shown = cards.some((c) => c.key === item.key);
        if (item.state === "rejected") {
          if (!shown) setCard(item.key, { kind: item.kind, createdAt: item.createdAt, heard: item.text ?? "", state: "failed", error: item.error, late: true });
          await store.delete(item.key);
        } else if (item.state === "uploaded" && item.captureId) {
          // Already followed here: its follower reports it.
          if (following.has(item.key)) continue;
          if (!shown) setCard(item.key, { kind: item.kind, createdAt: item.createdAt, heard: item.text ?? "", state: "thinking", late: true, captureId: item.captureId, ...aimedAt(item) });
          void follow(item.key, item.captureId, item.kind, item.createdAt);
        }
      }
      // Unsent entries go now, whatever retry delay they were waiting out; not those inside the server's Retry-After.
      for (const item of due(items, now, true)) {
        if (expired(item, now)) continue;
        if (!cards.some((c) => c.key === item.key)) setCard(item.key, { kind: item.kind, createdAt: item.createdAt, heard: item.text ?? "", state: "sending", late: true, ...aimedAt(item) });
        void upload(item);
      }
      // Those inside the server's Retry-After (a used-up week, or the minute's burst) wait it out quietly: their card said
      // so as they were refused, and a later visit doesn't say it again (founder, 5 Dec: "it should only show when tapping
      // at that moment"). Sent once the time comes; a card comes then, as the entry is saved (`unseen`).
      for (const item of heldBack(items, now)) {
        if (expired(item, now) || uploading.has(item.key)) continue;
        void upload(item);
      }
    },

    /** This queue follows this capture (and announces its outcome): a list need not follow it too. */
    isFollowing: (captureId: string) => followingIds.has(captureId),
    openCaptureStream,
  };
  return queue;
}

export type CaptureQueue = ReturnType<typeof createCaptureQueue>;
