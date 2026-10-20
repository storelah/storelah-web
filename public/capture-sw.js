/*
 * Capture outbox service worker: sends recordings and typed entries that are still in the outbox (IndexedDB) when
 * the browser fires Background Sync, which it does even after every tab of the app has closed (Chromium only:
 * Chrome, Edge, Android). Elsewhere the page resends on its next open (src/lib/audio/capture-queue.ts).
 *
 * It only handles `sync`: no fetch handler, no caching, so it never changes how the app loads.
 *
 * Each upload names the account that made the entry (OWNER: its `owner`), since the worker sends with whatever
 * session cookie the browser holds by then: the server refuses another account's entry (403), which stays in the
 * outbox for its owner's next sign-in.
 *
 * The names, the lease, the owner header and the answer rules mirror src/lib/audio/outbox-core.ts; keep them in step.
 */
const DB = "storelah-capture";
const STORE = "outbox";
const TAG = "capture-outbox";
/** outbox-core OWNER_HEADER. */
const OWNER = "x-capture-owner";
/** Longest the worker waits for a page that is uploading (holding a lease) before giving the sync back to the browser. */
const MAX_WAIT_MS = 45_000;
/** Longest Retry-After honoured, in seconds (outbox-core MAX_RETRY_AFTER_S). */
const MAX_RETRY_AFTER_S = 8 * 24 * 60 * 60;
/** Inside the server's Retry-After (outbox-core isHeldBack): not sent until it has passed. */
const heldBack = (item, now) => (item.limitedUntil || 0) > now;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("sync", (event) => {
  if (event.tag === TAG) event.waitUntil(flush());
});

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "key" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function all(db) {
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Read-modify-write in one transaction; `fn` returns the new item or null to leave it. */
function update(db, key, fn) {
  return new Promise((resolve) => {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    let result = null;
    const get = store.get(key);
    get.onsuccess = () => {
      if (!get.result) return;
      const next = fn(get.result);
      result = next || get.result;
      if (next) store.put(next);
    };
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => resolve(null);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Sends every pending item that no page holds a lease on. Items a page is still sending are waited for (up to
 * MAX_WAIT_MS): if that page was closed mid-upload its lease runs out and the worker sends the item. Items still
 * inside the server's Retry-After (limitedUntil, after a 429) are not sent. A network or server error, or an item
 * held back, rejects, so the browser schedules the sync again later.
 */
async function flush() {
  const db = await openDb();
  const deadline = Date.now() + MAX_WAIT_MS;
  let failed = false;
  const tried = new Set();
  for (;;) {
    const now = Date.now();
    const unsent = (await all(db)).filter((i) => i.state === "pending" && !tried.has(i.key));
    if (unsent.some((i) => heldBack(i, now))) failed = true;
    const pending = unsent.filter((i) => !heldBack(i, now));
    const free = pending.filter((i) => (i.leaseUntil || 0) <= now);
    for (const item of free) {
      tried.add(item.key);
      if (!(await send(db, item))) failed = true;
    }
    const leased = pending.filter((i) => (i.leaseUntil || 0) > now);
    if (leased.length === 0) break;
    const wait = Math.min(...leased.map((i) => i.leaseUntil)) - Date.now() + 250;
    if (Date.now() + wait > deadline) {
      failed = true; // a page is still on it; look again on the browser's next try
      break;
    }
    await sleep(wait);
  }
  if (failed) throw new Error("capture outbox: some entries were not sent yet");
}

/** One upload; true when the item needs nothing more from the worker. */
async function send(db, item) {
  const leased = await update(db, item.key, (cur) => (cur.state === "pending" ? { ...cur, leaseUntil: Date.now() + 30_000 } : null));
  if (!leased || leased.state !== "pending") return true;
  let body;
  let headers;
  // When the entry was made (outbox-core recordedAt): the server dates it from this, not from when it arrives.
  const recordedAt = item.createdAt > 0 ? new Date(item.createdAt).toISOString() : undefined;
  if (item.kind === "voice") {
    body = new FormData();
    body.append("audio", new Blob([item.audio || new ArrayBuffer(0)], { type: item.mime || "audio/wav" }), "capture.wav");
    if (item.appId) body.append("appId", item.appId);
    body.append("key", item.key);
    if (recordedAt) body.append("recordedAt", recordedAt);
    headers = { "x-capture-key": item.key };
  } else {
    body = JSON.stringify({ text: item.text, appId: item.appId, key: item.key, recordedAt });
    headers = { "content-type": "application/json", "x-capture-key": item.key };
  }
  if (item.owner) headers[OWNER] = item.owner;
  let status = 0;
  let json = null;
  let retryAfter = null;
  try {
    const res = await fetch("/api/capture", { method: "POST", body, headers, credentials: "same-origin" });
    status = res.status;
    retryAfter = res.headers.get("retry-after");
    json = await res.json().catch(() => null);
  } catch {
    status = 0;
  }
  if ((status === 200 || status === 202) && json && typeof json.captureId === "string") {
    await update(db, item.key, (cur) => (cur.state === "pending" ? { ...cur, state: "uploaded", captureId: json.captureId, audio: undefined, leaseUntil: 0, error: undefined } : null));
    return true;
  }
  const reason = json && typeof json.error === "string" ? json.error : status === 0 ? "No connection." : `The server answered ${status}.`;
  if (status === 401 || status === 403) {
    // Signed out, or someone else is signed in now: nothing to retry until its owner opens the app again.
    await update(db, item.key, (cur) => ({ ...cur, leaseUntil: 0, error: reason }));
    return true;
  }
  if (status === 0 || status === 408 || status === 429 || status >= 500 || status === 200 || status === 202) {
    // A 429 or 503 with Retry-After: neither the worker nor the page sends it again before then (outbox-core afterUpload).
    const seconds = Number(retryAfter);
    const waitMs = (status === 429 || status === 503) && Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, MAX_RETRY_AFTER_S) * 1000 : 0;
    const now = Date.now();
    await update(db, item.key, (cur) => {
      const attempts = (cur.attempts || 0) + 1;
      const limitedUntil = waitMs ? now + waitMs : undefined;
      const backoff = now + Math.min(60_000, 1_000 * 2 ** (attempts - 1));
      return { ...cur, leaseUntil: 0, attempts, nextAttemptAt: Math.max(backoff, limitedUntil || 0), limitedUntil, error: reason };
    });
    return false;
  }
  await update(db, item.key, (cur) => ({ ...cur, state: "rejected", audio: undefined, leaseUntil: 0, error: reason }));
  return true;
}
