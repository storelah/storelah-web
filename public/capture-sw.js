/*
 * Capture outbox service worker: sends recordings and typed entries that are still in the outbox (IndexedDB) when
 * the browser fires Background Sync, which it does even after every tab of the app has closed (Chromium only:
 * Chrome, Edge, Android). Elsewhere the page resends on its next open (src/lib/audio/capture-queue.ts).
 *
 * It only handles `sync`: no fetch handler, no caching, so it never changes how the app loads.
 *
 * The names, the lease and the answer rules mirror src/lib/audio/outbox-core.ts; keep them in step.
 */
const DB = "storelah-capture";
const STORE = "outbox";
const TAG = "capture-outbox";
/** Longest the worker waits for a page that is uploading (holding a lease) before giving the sync back to the browser. */
const MAX_WAIT_MS = 45_000;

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
 * MAX_WAIT_MS): if that page was closed mid-upload its lease runs out and the worker sends the item. A network or
 * server error rejects, so the browser schedules the sync again later.
 */
async function flush() {
  const db = await openDb();
  const deadline = Date.now() + MAX_WAIT_MS;
  let failed = false;
  const tried = new Set();
  for (;;) {
    const now = Date.now();
    const pending = (await all(db)).filter((i) => i.state === "pending" && !tried.has(i.key));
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
  if (item.kind === "voice") {
    body = new FormData();
    // The recording as it was made (WebM/Opus, MP4/AAC, or WAV for older items); the server goes by its type.
    body.append("audio", new Blob([item.audio || new ArrayBuffer(0)], { type: item.mime || "audio/wav" }), "capture");
    if (item.appId) body.append("appId", item.appId);
    body.append("key", item.key);
  } else {
    body = JSON.stringify({ text: item.text, appId: item.appId, key: item.key });
    headers = { "content-type": "application/json" };
  }
  let status = 0;
  let json = null;
  try {
    const res = await fetch("/api/capture", { method: "POST", body, headers, credentials: "same-origin" });
    status = res.status;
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
    // Signed out: nothing to retry until the person opens the app again.
    await update(db, item.key, (cur) => ({ ...cur, leaseUntil: 0, error: reason }));
    return true;
  }
  if (status === 0 || status === 408 || status === 429 || status >= 500 || status === 200 || status === 202) {
    await update(db, item.key, (cur) => ({ ...cur, leaseUntil: 0, attempts: (cur.attempts || 0) + 1, error: reason }));
    return false;
  }
  await update(db, item.key, (cur) => ({ ...cur, state: "rejected", audio: undefined, leaseUntil: 0, error: reason }));
  return true;
}
