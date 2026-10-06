/**
 * The capture outbox in IndexedDB (rules in ./outbox-core.ts), plus the service worker that sends it after the tab
 * has closed where the browser supports Background Sync (Chromium: Chrome, Edge, Android). Safari, iOS and Firefox
 * have no Background Sync: there, anything still unsent is sent the next time the app is opened (or when the
 * connection returns while it is open).
 *
 * When IndexedDB is unavailable (some private modes), every call degrades to an in-memory map: the entry is still
 * sent and processed, it just does not survive closing the tab before the upload finishes.
 */
import { OUTBOX_DB, OUTBOX_STORE, SYNC_TAG, type OutboxItem } from "./outbox-core";

const memory = new Map<string, OutboxItem>();
let opening: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  if (opening) return opening;
  opening = new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(OUTBOX_DB, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(OUTBOX_STORE)) req.result.createObjectStore(OUTBOX_STORE, { keyPath: "key" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return opening;
}

function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return open().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        if (!db) return resolve(undefined);
        const tx = db.transaction(OUTBOX_STORE, mode);
        const req = fn(tx.objectStore(OUTBOX_STORE));
        tx.oncomplete = () => resolve(req ? req.result : undefined);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      }),
  );
}

export async function putItem(item: OutboxItem): Promise<void> {
  memory.set(item.key, item);
  await run("readwrite", (s) => s.put(item)).catch(() => undefined);
}

export async function allItems(): Promise<OutboxItem[]> {
  const stored = await run<OutboxItem[]>("readonly", (s) => s.getAll()).catch(() => undefined);
  if (!stored) return [...memory.values()];
  // An item the in-memory copy knows about that IndexedDB lost (a failed write) is still worth sending.
  const keys = new Set(stored.map((i) => i.key));
  return [...stored, ...[...memory.values()].filter((i) => !keys.has(i.key))];
}

/**
 * Changes one item in a single read-write transaction, so the page and the service worker never overwrite each
 * other's newer state with an older copy. `fn` returns the new item, or null to leave it as it is.
 */
export async function updateItem(key: string, fn: (item: OutboxItem) => OutboxItem | null): Promise<OutboxItem | null> {
  const db = await open();
  if (!db) {
    const cur = memory.get(key);
    const next = cur ? fn(cur) : null;
    if (next) memory.set(key, next);
    return next ?? cur ?? null;
  }
  return new Promise((resolve) => {
    const tx = db.transaction(OUTBOX_STORE, "readwrite");
    const store = tx.objectStore(OUTBOX_STORE);
    let result: OutboxItem | null = null;
    const get = store.get(key);
    get.onsuccess = () => {
      const cur = (get.result as OutboxItem | undefined) ?? memory.get(key);
      if (!cur) return;
      const next = fn(cur);
      result = next ?? cur;
      if (next) {
        store.put(next);
        memory.set(key, next);
      }
    };
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => resolve(memory.get(key) ?? null);
    tx.onabort = () => resolve(memory.get(key) ?? null);
  });
}

export async function deleteItem(key: string): Promise<void> {
  memory.delete(key);
  await run("readwrite", (s) => s.delete(key)).catch(() => undefined);
}

type SyncRegistration = ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } };

/** Registers the outbox's service worker once; harmless where service workers are unsupported. */
export async function registerOutboxWorker(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    await navigator.serviceWorker.register("/capture-sw.js", { scope: "/" });
  } catch {
    // No worker: unsent entries go out the next time the app is opened.
  }
}

/** True where pending uploads can go out after the tab is closed (Background Sync). */
export async function backgroundSyncSupported(): Promise<boolean> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return false;
  const reg = (await navigator.serviceWorker.getRegistration("/").catch(() => undefined)) as SyncRegistration | undefined;
  return !!reg?.sync;
}

/** Asks the browser to run the worker's outbox flush when it is online, even if every tab has closed by then. */
export async function requestBackgroundSync(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const reg = (await navigator.serviceWorker.getRegistration("/")) as SyncRegistration | undefined;
    await reg?.sync?.register(SYNC_TAG);
  } catch {
    // Unsupported or refused (e.g. permission policy): resend-on-open covers it.
  }
}
