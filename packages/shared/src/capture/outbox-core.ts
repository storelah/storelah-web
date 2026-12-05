/**
 * The capture outbox's rules, with no browser APIs, so they are unit-tested (agent/tests/capture-outbox.test.ts).
 *
 * Every recording or typed entry becomes an OutboxItem in IndexedDB the moment it is made (src/lib/audio/outbox.ts),
 * before any network: closing the tab, losing the connection or killing the browser cannot lose it. Its life:
 *
 *   pending ──upload 200/202──▶ uploaded (captureId; the audio is dropped) ──poll: not "processing"──▶ deleted
 *      │  └─ network error / 408 / 429 / 5xx: attempts+1, retried after retryDelay, or the server's Retry-After when
 *      │     longer (429: over the per-user rate limit), on page open, `online`, next open or the service worker's
 *      │     Background Sync; a Retry-After (limitedUntil) holds even on those fresh chances
 *      ├─ 400 / 413 / 415 / other 4xx: rejected (shown once, then deleted)
 *      └─ 401 / 403: kept as pending, not retried until the app is opened again (signed out, or no pre-release code)
 *
 * `key` is the idempotency key the server stores with the capture (captures.client_key), so an upload that reached
 * the server but whose answer was lost, sent again by the page or by the service worker, never makes a second entry.
 * The page holds a short lease on an item while it uploads it; the service worker skips leased items until the lease
 * runs out, so the two do not normally send the same item at once (and if they do, the key de-duplicates it).
 *
 * `owner` is the account that made the entry. A browser's outbox is shared by every account signed in on it, so an entry
 * is only ever sent as its owner's: the page shows and sends only the signed-in user's items (queue-core ownedStore),
 * and every upload names its owner in OWNER_HEADER, which the server refuses (403, kept) under any other account. That
 * also holds the service worker, which sends with whatever session cookie the browser has by then.
 *
 * public/capture-sw.js repeats the few rules it needs (names, lease, classify, owner header) in plain JavaScript; keep
 * them in step.
 */

export const OUTBOX_DB = "storelah-capture";
export const OUTBOX_STORE = "outbox";
export const SYNC_TAG = "capture-outbox";
/** The user id an upload is made for (OutboxItem.owner); POST /api/capture refuses it under another account. */
export const OWNER_HEADER = "x-capture-owner";
/** Why an entry made by another account is not taken (403: the outbox keeps it for its owner's next sign-in). */
export const OTHER_ACCOUNT_MESSAGE = "This entry was made by another account. It is sent when that account signs in again.";

/** keepalive requests may carry at most 64 KiB in flight per page; stay under it with room for the multipart framing. */
export const KEEPALIVE_MAX_BYTES = 60_000;
/** How long the page's claim on an item it is uploading keeps the service worker off it. */
export const LEASE_MS = 30_000;
/**
 * Items older than this are given up on (a capture accepted but never looked at again, or never sendable). Two weeks:
 * an entry made once the weekly Ingest quota is used up waits up to a week for it to reset, and still has a week after.
 */
export const MAX_AGE_MS = 14 * 24 * 60 * 60_000;
const RETRY_BASE_MS = 1_000;
const RETRY_MAX_MS = 60_000;
/**
 * Longest Retry-After honoured: a week and a day (a used-up weekly quota answers with the time until it resets, up to
 * a week; the item is kept and sent then).
 */
const MAX_RETRY_AFTER_S = 8 * 24 * 60 * 60;

export type OutboxState = "pending" | "uploaded" | "rejected";

export type OutboxItem = {
  /** Idempotency key, also the IndexedDB key. */
  key: string;
  kind: "voice" | "text";
  /**
   * The user id of the account that made it (the web's outbox, shared by every account on the browser; the phone keeps
   * one outbox per user instead). Never sent, shown or reported under another account. Absent on entries stored before
   * owners were recorded: those go to whoever is signed in, as they always did.
   */
  owner?: string;
  text?: string;
  /** The WAV bytes (an ArrayBuffer rather than a Blob: Safari has been unreliable storing Blobs in IndexedDB). */
  audio?: ArrayBuffer;
  /**
   * Where the recording is kept instead, as a file (the phone app): the store owns that file and deletes it once the
   * item no longer names it (accepted, rejected, deleted). Dropped with the bytes when the item is accepted or rejected.
   */
  audioUri?: string;
  mime?: string;
  appId?: string;
  /** The entry it changes (a preview's "Edit by voice"), sent as `recordId`: its values change, nothing is added. */
  recordId?: string;
  createdAt: number;
  state: OutboxState;
  attempts: number;
  /** Not retried before this time (ms). */
  nextAttemptAt: number;
  /**
   * Not sent before this time (ms) on any chance, a fresh page open included: the server's Retry-After (over the rate
   * limit, or the limiter down). Unlike the plain backoff in nextAttemptAt, nothing skips it.
   */
  limitedUntil?: number;
  /** The page is uploading it until this time (ms); the service worker leaves it alone until then. */
  leaseUntil: number;
  captureId?: string;
  error?: string;
};

export type NewEntry =
  | { kind: "voice"; audio: ArrayBuffer; mime: string; appId?: string; recordId?: string }
  | { kind: "voice"; audioUri: string; mime: string; appId?: string; recordId?: string }
  | { kind: "text"; text: string; appId?: string; recordId?: string };

export function newItem(entry: NewEntry, key: string, now: number): OutboxItem {
  return { ...entry, key, createdAt: now, state: "pending", attempts: 0, nextAttemptAt: now, leaseUntil: 0 };
}

/**
 * When the entry was made, as its upload sends it (`recordedAt`, ISO 8601): the server dates the capture, and reads
 * "today" and "yesterday" in it, from this rather than from when the upload arrives (offline, or held back by a
 * Retry-After). Undefined for an item without a usable createdAt (the server then dates it on arrival).
 */
export function recordedAt(item: Pick<OutboxItem, "createdAt">): string | undefined {
  return Number.isFinite(item.createdAt) && item.createdAt > 0 ? new Date(item.createdAt).toISOString() : undefined;
}

/** Whether `userId` may see and send this item: its owner, or anyone for an entry stored before owners were recorded. */
export const ownedBy = (item: Pick<OutboxItem, "owner">, userId: string) => !item.owner || item.owner === userId;

/** Whether an upload names an owner (OWNER_HEADER) other than the signed-in user: refused, never stored as theirs. */
export const foreignOwner = (owner: string | null | undefined, userId: string) => !!owner && owner !== userId;

/** A random idempotency key that the server accepts (/^[A-Za-z0-9_-]{8,64}$/). */
export function newKey(random: (n: number) => Uint8Array): string {
  return [...random(16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** 1 s, 2 s, 4 s … capped at a minute. `attempts` counts the failures so far (1 after the first). */
export function retryDelay(attempts: number): number {
  return Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** Math.max(0, attempts - 1));
}

export type UploadOutcome =
  | { kind: "accepted"; captureId: string }
  | { kind: "retry"; reason: string; /** 429: over the rate limit, not a connection problem. */ limited?: boolean; /** 429 for the week's Entries quota (the body says `quota`), not the minute's burst. */ quota?: true; /** The server's Retry-After, in ms. */ retryAfterMs?: number }
  | { kind: "rejected"; reason: string }
  | { kind: "signed-out"; reason: string };

/**
 * What an upload's answer means for the item. `status` 0 is a network error (no answer at all). `retryAfter` is the
 * answer's Retry-After header (seconds), honoured on a 429 or 503.
 */
export function classify(status: number, body: { captureId?: unknown; error?: unknown; quota?: unknown } | null, retryAfter?: string | null): UploadOutcome {
  const reason = typeof body?.error === "string" ? body.error : status === 0 ? "No connection." : `The server answered ${status}.`;
  if ((status === 200 || status === 202) && typeof body?.captureId === "string") return { kind: "accepted", captureId: body.captureId };
  if (status === 401 || status === 403) return { kind: "signed-out", reason };
  if (status === 429 || status === 503) {
    const seconds = Number(retryAfter);
    const retryAfterMs = Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, MAX_RETRY_AFTER_S) * 1000 : undefined;
    const quota = status === 429 && body?.quota === true ? { quota: true as const } : {};
    return { kind: "retry", reason, ...(status === 429 ? { limited: true } : {}), ...quota, ...(retryAfterMs ? { retryAfterMs } : {}) };
  }
  if (status === 0 || status === 408 || status >= 500 || status === 200 || status === 202) return { kind: "retry", reason };
  return { kind: "rejected", reason };
}

/** The item after an upload attempt. Accepted items lose their audio: the server has it in storage now. */
export function afterUpload(item: OutboxItem, outcome: UploadOutcome, now: number): OutboxItem {
  switch (outcome.kind) {
    case "accepted":
      return { ...item, state: "uploaded", captureId: outcome.captureId, audio: undefined, audioUri: undefined, leaseUntil: 0, error: undefined };
    case "rejected":
      return { ...item, state: "rejected", audio: undefined, audioUri: undefined, leaseUntil: 0, error: outcome.reason };
    case "signed-out":
      return { ...item, leaseUntil: 0, error: outcome.reason };
    case "retry": {
      const attempts = item.attempts + 1;
      const limitedUntil = outcome.retryAfterMs ? now + outcome.retryAfterMs : undefined;
      return { ...item, attempts, nextAttemptAt: Math.max(now + retryDelay(attempts), limitedUntil ?? 0), limitedUntil, leaseUntil: 0, error: outcome.reason };
    }
  }
}

/** Whether the server asked for this item to wait (Retry-After) and that time has not come yet. */
export const isHeldBack = (item: OutboxItem, now: number) => (item.limitedUntil ?? 0) > now;

/**
 * Pending items that may be sent now: not waiting out a retry delay, not leased by another sender, and never inside
 * the server's Retry-After. `ignoreDelay` (a fresh chance: the page opened, the connection came back) skips only the
 * plain backoff.
 */
export function due(items: OutboxItem[], now: number, ignoreDelay = false): OutboxItem[] {
  return items
    .filter((i) => i.state === "pending" && i.leaseUntil <= now && !isHeldBack(i, now) && (ignoreDelay || i.nextAttemptAt <= now))
    .sort((a, b) => a.createdAt - b.createdAt);
}

/** Pending, unleased items still inside the server's Retry-After: sent once it has passed, oldest first. */
export function heldBack(items: OutboxItem[], now: number): OutboxItem[] {
  return items.filter((i) => i.state === "pending" && i.leaseUntil <= now && isHeldBack(i, now)).sort((a, b) => a.createdAt - b.createdAt);
}

export const expired = (item: OutboxItem, now: number) => now - item.createdAt > MAX_AGE_MS;

/** The request body's size, to decide on keepalive (which lets the request finish after the page has gone). */
export function bodySize(item: OutboxItem): number {
  return item.kind === "voice" ? (item.audio?.byteLength ?? 0) + 512 : new TextEncoder().encode(item.text ?? "").length + 128;
}
export const canKeepalive = (item: OutboxItem) => bodySize(item) <= KEEPALIVE_MAX_BYTES;

/** A capture's status that ends polling: everything but "processing". */
export const isFinal = (status: string) => status !== "processing";

/**
 * How long to wait before polling a processing capture again: quick at first (most finish in a few seconds), then easing
 * off. `live`: the capture was just recorded and its card follows its steps, so the first seconds are polled
 * a little faster (a step lasts ~0.5–2 s).
 */
export const LIVE_POLL_MS = 450;
export function pollDelay(elapsedMs: number, live = false): number {
  if (live && elapsedMs < 6_000) return LIVE_POLL_MS;
  if (elapsedMs < 10_000) return 700;
  if (elapsedMs < 30_000) return 1_500;
  if (elapsedMs < 120_000) return 3_000;
  return 10_000;
}
