// The capture outbox on this phone (03-ARCHITECTURE.md "Offline capture outbox"): every entry is written here before
// anything is sent, so closing the app or losing the connection cannot lose it. A SQLite table whose rows carry the
// user they belong to; a store is bound to one user and every statement filters on it, so only the current user's
// entries are ever read, sent or counted, and signing out wipes exactly theirs.
//
// A recording is never kept in the table: its WAV is moved into Documents/outbox/<user>/<key>.wav when it is filed,
// and the row keeps that path relative to Documents (iOS moves the app's container on an update or a restore, so a
// full path would point into the old one); it is resolved against this install's Documents when the row is read. The
// store owns the file from then on and deletes it as soon as its row no longer names it (accepted or rejected:
// outbox-core drops `audioUri`), when the row is deleted (sent, expired) and on wipe, which also deletes the copies
// iOS made of recordings to send them (Caches/uploads/).
//
// Statements on the one connection run one at a time (`serial`): the queue's sender, its follower and `resume()` may
// read-modify-write the same row at once, and expo-sqlite's async calls do not queue themselves.
import * as FileSystem from "expo-file-system/legacy";
import { openDatabaseAsync, type SQLiteDatabase } from "expo-sqlite";

import type { OutboxItem, OutboxState } from "@storelah/shared/capture/outbox-core";

export const OUTBOX_DB_NAME = "storelah-outbox.db";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS outbox (
  user_id TEXT NOT NULL,
  key TEXT NOT NULL,
  kind TEXT NOT NULL,
  text TEXT,
  audio_uri TEXT,
  mime TEXT,
  app_id TEXT,
  record_id TEXT,
  created_at INTEGER NOT NULL,
  state TEXT NOT NULL,
  attempts INTEGER NOT NULL,
  next_attempt_at INTEGER NOT NULL,
  limited_until INTEGER,
  lease_until INTEGER NOT NULL,
  capture_id TEXT,
  error TEXT,
  PRIMARY KEY (user_id, key)
);`;

/**
 * Columns added since the table was first made: an install whose table is older gains them in place when the database
 * opens (SQLite's ADD COLUMN keeps its rows, each reading null there). Never dropped or renamed.
 */
const ADDED_COLUMNS: readonly (readonly [name: string, type: string])[] = [
  // The entry a recording changes (a preview's "Change by voice", round 76).
  ["record_id", "TEXT"],
];

type Row = {
  user_id: string;
  key: string;
  kind: string;
  text: string | null;
  audio_uri: string | null;
  mime: string | null;
  app_id: string | null;
  record_id?: string | null;
  created_at: number;
  state: string;
  attempts: number;
  next_attempt_at: number;
  limited_until: number | null;
  lease_until: number;
  capture_id: string | null;
  error: string | null;
};

export type OutboxStore = {
  all(): Promise<OutboxItem[]>;
  put(item: OutboxItem): Promise<void>;
  update(key: string, fn: (item: OutboxItem) => OutboxItem | null): Promise<OutboxItem | null>;
  delete(key: string): Promise<void>;
  /** Entries not yet accepted by the server (what signing out would lose). */
  pendingCount(): Promise<number>;
  /** Deletes every entry of this user and their recordings. */
  wipe(): Promise<void>;
};

let db: Promise<SQLiteDatabase> | null = null;
let chain: Promise<unknown> = Promise.resolve();

/** The outbox database, opened (and its table made) once; a failed open is tried again on the next call. */
function database(): Promise<SQLiteDatabase> {
  if (!db) {
    const opening = openDatabaseAsync(OUTBOX_DB_NAME).then(async (conn) => {
      await conn.execAsync(SCHEMA);
      const columns = (await conn.getAllAsync<{ name: string }>("PRAGMA table_info(outbox)")) ?? [];
      for (const [name, type] of ADDED_COLUMNS) {
        if (!columns.some((c) => c.name === name))
          await conn.execAsync(`ALTER TABLE outbox ADD COLUMN ${name} ${type}`);
      }
      return conn;
    });
    opening.catch(() => {
      if (db === opening) db = null;
    });
    db = opening;
  }
  return db;
}

/** Runs `task` after every earlier statement, whatever they ended in. */
function serial<T>(task: (conn: SQLiteDatabase) => Promise<T>): Promise<T> {
  const run = chain.then(
    () => database().then(task),
    () => database().then(task),
  );
  chain = run.catch(() => {});
  return run;
}

/** Forgets the open connection (tests open a fresh database each time). */
export function resetOutboxDatabase(): void {
  db = null;
  chain = Promise.resolve();
}

/** This user's recordings folder. The id is encoded so it can only ever name one folder under outbox/. */
export function outboxDir(userId: string): string {
  return `${FileSystem.documentDirectory ?? ""}outbox/${encodeURIComponent(userId)}/`;
}

const documents = () => FileSystem.documentDirectory ?? "";

/** What a row keeps for a recording: its path from Documents when it is in there, anything else as it is. */
function storedPath(uri: string | undefined): string | null {
  if (!uri) return null;
  const root = documents();
  return root && uri.startsWith(root) ? uri.slice(root.length) : uri;
}

/** A row's recording as a uri in this install's Documents (a path kept whole, with a scheme or from /, as it is). */
function located(path: string | null): string | undefined {
  if (path == null) return undefined;
  return /^([a-z][a-z0-9+.-]*:|\/)/i.test(path) ? path : `${documents()}${path}`;
}

/** Where iOS's multipart uploadAsync writes the body it sends (Caches/uploads/); it never deletes what it writes. */
function uploadCopiesDir(): string | null {
  return FileSystem.cacheDirectory ? `${FileSystem.cacheDirectory}uploads/` : null;
}

/** The copy of the recording at `uri` that sending it as multipart leaves (named by its file name), if any. */
function uploadCopyOf(uri: string): string | null {
  const dir = uploadCopiesDir();
  const name = uri.split(/[?#]/)[0].split("/").pop();
  if (!dir || !name) return null;
  let file = name;
  try {
    file = decodeURIComponent(name);
  } catch {
    // Not percent-encoded: the name as it is.
  }
  return `${dir}${encodeURIComponent(file)}`;
}

const STATES: readonly OutboxState[] = ["pending", "uploaded", "rejected"];
const opt = <T>(v: T | null): T | undefined => (v == null ? undefined : v);

function fromRow(r: Row): OutboxItem | null {
  if ((r.kind !== "text" && r.kind !== "voice") || !STATES.includes(r.state as OutboxState)) return null;
  return {
    key: r.key,
    kind: r.kind,
    text: opt(r.text),
    audioUri: located(r.audio_uri),
    mime: opt(r.mime),
    appId: opt(r.app_id),
    recordId: opt(r.record_id ?? null),
    createdAt: r.created_at,
    state: r.state as OutboxState,
    attempts: r.attempts,
    nextAttemptAt: r.next_attempt_at,
    limitedUntil: opt(r.limited_until),
    leaseUntil: r.lease_until,
    captureId: opt(r.capture_id),
    error: opt(r.error),
  };
}

const rowsOf = (rows: Row[]) => rows.map(fromRow).filter((i): i is OutboxItem => i != null);

/** Writes the whole item (insert or replace). Bytes never go in: a recording is its file. */
function write(conn: SQLiteDatabase, userId: string, i: OutboxItem) {
  return conn.runAsync(
    `INSERT OR REPLACE INTO outbox (user_id, key, kind, text, audio_uri, mime, app_id, record_id, created_at, state,
       attempts, next_attempt_at, limited_until, lease_until, capture_id, error)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    userId,
    i.key,
    i.kind,
    i.text ?? null,
    storedPath(i.audioUri),
    i.mime ?? null,
    i.appId ?? null,
    i.recordId ?? null,
    i.createdAt,
    i.state,
    i.attempts,
    i.nextAttemptAt,
    i.limitedUntil ?? null,
    i.leaseUntil,
    i.captureId ?? null,
    i.error ?? null,
  );
}

async function readOne(conn: SQLiteDatabase, userId: string, key: string): Promise<OutboxItem | null> {
  const row = await conn.getFirstAsync<Row>("SELECT * FROM outbox WHERE user_id = ? AND key = ?", userId, key);
  return row ? fromRow(row) : null;
}

/** Deletes a recording that no row names any more. Best effort: a file already gone is what was wanted. */
async function release(uri: string | null | undefined): Promise<void> {
  if (!uri) return;
  await FileSystem.deleteAsync(uri, { idempotent: true }).catch((e: unknown) =>
    console.warn("Capture outbox could not delete a recording", e),
  );
}

/** Deletes the copy sending the recording at `uri` left behind, once that request has settled. Best effort. */
export function releaseUploadCopy(uri: string): Promise<void> {
  return release(uploadCopyOf(uri));
}

const extensionOf = (uri: string) => /(\.[A-Za-z0-9]{1,5})$/.exec(uri.split(/[?#]/)[0])?.[1] ?? ".wav";

/**
 * Moves a new recording into this user's folder, named by the entry's key, and returns where it is now. Left where
 * it is when it cannot be moved (it is still that entry's recording, and a missing file is reported when sending).
 */
async function adopt(userId: string, key: string, uri: string): Promise<string> {
  const dir = outboxDir(userId);
  if (uri.startsWith(dir)) return uri;
  const to = `${dir}${key}${extensionOf(uri)}`;
  try {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    await FileSystem.moveAsync({ from: uri, to });
    return to;
  } catch (e) {
    console.warn("Capture outbox could not move a recording", e);
    return uri;
  }
}

export function createOutboxStore(userId: string): OutboxStore {
  return {
    all: () =>
      serial(async (conn) =>
        rowsOf(await conn.getAllAsync<Row>("SELECT * FROM outbox WHERE user_id = ? ORDER BY created_at", userId)),
      ),

    put: async (item) => {
      const audioUri = item.audioUri ? await adopt(userId, item.key, item.audioUri) : undefined;
      const { audio: _bytes, ...rest } = item;
      const replaced = await serial(async (conn) => {
        const cur = await readOne(conn, userId, item.key);
        await write(conn, userId, { ...rest, audioUri });
        return cur;
      });
      if (replaced?.audioUri !== audioUri) await release(replaced?.audioUri);
    },

    // As the web outbox: the item after `fn` (or as it was when `fn` declined), null when it is not there.
    update: async (key, fn) => {
      let dropped: string | undefined;
      const result = await serial(async (conn) => {
        const cur = await readOne(conn, userId, key);
        if (!cur) return null;
        const next = fn(cur);
        if (!next) return cur;
        const { audio: _bytes, ...rest } = next;
        await write(conn, userId, rest);
        if (cur.audioUri && cur.audioUri !== rest.audioUri) dropped = cur.audioUri;
        return rest;
      });
      await release(dropped);
      return result;
    },

    delete: async (key) => {
      const gone = await serial(async (conn) => {
        const cur = await readOne(conn, userId, key);
        if (cur) await conn.runAsync("DELETE FROM outbox WHERE user_id = ? AND key = ?", userId, key);
        return cur;
      });
      await release(gone?.audioUri);
    },

    pendingCount: () =>
      serial(async (conn) => {
        const row = await conn.getFirstAsync<{ n: number }>(
          "SELECT COUNT(*) AS n FROM outbox WHERE user_id = ? AND state = 'pending'",
          userId,
        );
        return row?.n ?? 0;
      }),

    // The rows go first and must: a failure there is reported to sign-out. Then the folder, any recording that could
    // not be moved into it, and the copies sending them left.
    wipe: async () => {
      const files = await serial(async (conn) => {
        const rows = await conn.getAllAsync<{ audio_uri: string }>(
          "SELECT audio_uri FROM outbox WHERE user_id = ? AND audio_uri IS NOT NULL",
          userId,
        );
        await conn.runAsync("DELETE FROM outbox WHERE user_id = ?", userId);
        return rows.map((r) => located(r.audio_uri)).filter((f): f is string => f != null);
      });
      const dir = outboxDir(userId);
      await FileSystem.deleteAsync(dir, { idempotent: true });
      const copies = uploadCopiesDir();
      if (copies) await FileSystem.deleteAsync(copies, { idempotent: true });
      await Promise.all(files.filter((f) => !f.startsWith(dir)).map(release));
    },
  };
}
