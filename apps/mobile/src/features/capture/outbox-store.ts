// The capture outbox on this phone (03-ARCHITECTURE.md "Offline capture outbox"): every typed entry is written here
// before anything is sent, so closing the app or losing the connection cannot lose it. One list per signed-in user
// (expo-sqlite's kv-store, key `storelah:outbox:<userId>`), so only the current user's entries are ever read or sent,
// and signing out wipes exactly that user's list. Writes are serialised: the queue's sender, its follower and
// `resume()` may touch the same list at once.
import { Storage } from "expo-sqlite/kv-store";

import type { OutboxItem } from "@storelah/shared/capture/outbox-core";

export const outboxKey = (userId: string) => `storelah:outbox:${userId}`;

export type OutboxStore = {
  all(): Promise<OutboxItem[]>;
  put(item: OutboxItem): Promise<void>;
  update(key: string, fn: (item: OutboxItem) => OutboxItem | null): Promise<OutboxItem | null>;
  delete(key: string): Promise<void>;
  /** Entries not yet accepted by the server (what signing out would lose). */
  pendingCount(): Promise<number>;
  /** Deletes every entry of this user. */
  wipe(): Promise<void>;
};

const isItem = (v: unknown): v is OutboxItem =>
  typeof v === "object" && v != null && typeof (v as OutboxItem).key === "string";

export function createOutboxStore(userId: string): OutboxStore {
  const storageKey = outboxKey(userId);
  let chain: Promise<unknown> = Promise.resolve();

  /** Runs `task` after every earlier one, whatever they ended in. */
  function serial<T>(task: () => Promise<T>): Promise<T> {
    const run = chain.then(task, task);
    chain = run.catch(() => {});
    return run;
  }

  async function read(): Promise<OutboxItem[]> {
    const raw = await Storage.getItem(storageKey);
    if (!raw) return [];
    try {
      const list: unknown = JSON.parse(raw);
      return Array.isArray(list) ? list.filter(isItem) : [];
    } catch {
      return [];
    }
  }

  // Bytes never go into the list: a voice entry's audio lives in its own file (T40b), only its path is kept here.
  const write = (items: OutboxItem[]) =>
    Storage.setItem(storageKey, JSON.stringify(items.map(({ audio: _audio, ...rest }) => rest)));

  return {
    all: () => serial(read),
    put: (item) =>
      serial(async () => {
        const items = await read();
        await write([...items.filter((i) => i.key !== item.key), item]);
      }),
    // As the web outbox: the item after `fn` (or as it was when `fn` declined), null when it is not there.
    update: (key, fn) =>
      serial(async () => {
        const items = await read();
        const cur = items.find((i) => i.key === key);
        if (!cur) return null;
        const next = fn(cur);
        if (!next) return cur;
        await write(items.map((i) => (i.key === key ? next : i)));
        return next;
      }),
    delete: (key) =>
      serial(async () => {
        const items = await read();
        if (items.some((i) => i.key === key)) await write(items.filter((i) => i.key !== key));
      }),
    pendingCount: () => serial(async () => (await read()).filter((i) => i.state === "pending").length),
    wipe: () => serial(async () => void (await Storage.removeItem(storageKey))),
  };
}
