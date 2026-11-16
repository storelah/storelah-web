// The query persister (03-ARCHITECTURE.md "Data and state", Persister): the TanStack Query cache is kept on the phone
// in expo-sqlite's kv-store, so a launch draws the last apps, data and logs at once (and offline) while the queries
// refetch behind them. Built on query-core's own dehydrate/hydrate, so it needs no extra package.
//
// Rules: only settled successes are kept (never an error, a pending fetch or a mutation); a query can opt out with
// `meta: { persist: false }`, and one that asks to be forgotten sooner than MAX_AGE_MS (its gcTime) is never kept, so a
// copy that lives only while its screen is open is never drawn from disk later; anything older than
// MAX_AGE_MS is dropped on save and on restore; a new app version or a CACHE_FORMAT bump (both in the buster) starts
// from empty, since a cached shape may no longer match, but a new build number alone does not (see CACHE_FORMAT). The
// cache is one user's: every change of who is signed in (resetSessionCache) clears it, and writes are serialised with
// clears, so a save already under way can never land after the clear and bring the last user's data back.
import { dehydrate, hydrate, type DehydratedState, type Query, type QueryClient } from "@tanstack/react-query";
import Constants from "expo-constants";
import { Storage } from "expo-sqlite/kv-store";
import { useEffect, useState } from "react";
import { AppState } from "react-native";

import { qk } from "./queries/keys";

export const QUERY_CACHE_KEY = "storelah:queryCache";

/** How long a cached answer is worth drawing at launch. Also the client's gcTime, so the cache outlives its screens. */
export const MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Saves are batched: at most one per this many ms while queries settle (and at once when the app leaves). */
export const SAVE_THROTTLE_MS = 1000;

/** The most a saved cache may hold, in characters of JSON. Beyond it the oldest answers are left out. */
export const MAX_SAVED_CHARS = 2_000_000;

/** A launch waits this long at most for the restore; a slow disk never holds the splash screen. */
export const RESTORE_TIMEOUT_MS = 1500;

/**
 * Bump CACHE_FORMAT in any change that alters the shape of a persisted answer. EAS raises only the build number
 * (eas.json `appVersionSource: "remote"`, `autoIncrement`) and the marketing version stays put, so a new build alone
 * does not empty the cache; reading the build number would need a native module outside the dependency set.
 */
// 2: Home's lines (GET /api/home/now) carry each one's `collectionId`, which Up next ticks by.
const CACHE_FORMAT = 2;

/** Pure: the buster for one app version and cache format. */
export function cacheBuster(version: string | undefined, format: number = CACHE_FORMAT): string {
  return `${version ?? "dev"}:${format}`;
}

export const CACHE_BUSTER = cacheBuster(Constants.expoConfig?.version);

type Saved = { buster: string; savedAt: number; state: DehydratedState };

type DehydratedQuery = DehydratedState["queries"][number];

/**
 * Pure: whether a query is kept across launches. A query whose gcTime is under MAX_AGE_MS has said how long it may
 * outlive its screen; keeping it on disk for a day would break that (a gcTime 0, staleTime Infinity copy would be put
 * back at launch and never read again).
 */
export function persistable(query: Pick<Query, "state" | "meta" | "gcTime">, now: number = Date.now()): boolean {
  return (
    query.state.status === "success" &&
    query.meta?.persist !== false &&
    query.gcTime >= MAX_AGE_MS &&
    now - query.state.dataUpdatedAt <= MAX_AGE_MS
  );
}

const isMe = (q: DehydratedQuery) => q.queryHash === JSON.stringify(qk.me);

/**
 * Pure: the queries to save, within `budget` characters. The session's own answer (me) goes first, since the session
 * gate draws from it, then the newest answers. Returns the JSON to store.
 */
export function serialise(state: DehydratedState, now: number, budget: number = MAX_SAVED_CHARS): string {
  const sized = state.queries.map((q) => ({ q, size: JSON.stringify(q).length }));
  sized.sort((a, b) => Number(isMe(b.q)) - Number(isMe(a.q)) || b.q.state.dataUpdatedAt - a.q.state.dataUpdatedAt);
  const kept: DehydratedQuery[] = [];
  let used = 0;
  for (const { q, size } of sized) {
    if (used + size > budget) continue;
    kept.push(q);
    used += size;
  }
  const saved: Saved = { buster: CACHE_BUSTER, savedAt: now, state: { mutations: [], queries: kept } };
  return JSON.stringify(saved);
}

/** Pure: the saved state worth restoring, or null for a stale, foreign or unreadable one. */
export function readSaved(raw: string | null, now: number): DehydratedState | null {
  if (!raw) return null;
  let saved: Partial<Saved>;
  try {
    saved = JSON.parse(raw) as Partial<Saved>;
  } catch {
    return null;
  }
  if (saved?.buster !== CACHE_BUSTER || !Array.isArray(saved.state?.queries)) return null;
  const queries = saved.state.queries.filter(
    (q) => q?.state?.status === "success" && now - (q.state.dataUpdatedAt ?? 0) <= MAX_AGE_MS,
  );
  return queries.length ? { mutations: [], queries } : null;
}

// Writes and clears run one after another, in the order they were asked for. `cleared` counts the clears, so a restore
// still reading when one happens puts nothing back.
let cleared = 0;
let chain: Promise<unknown> = Promise.resolve();
function serially(job: () => Promise<unknown>): Promise<void> {
  const next = chain.then(job, job);
  chain = next.catch(() => {});
  return next.then(
    () => {},
    (e) => console.warn("Query cache storage failed", e),
  );
}

/** Saves what the cache holds now. Nothing worth keeping removes the saved copy. */
export function saveQueryCache(client: QueryClient): Promise<void> {
  return serially(async () => {
    const now = Date.now();
    const state = dehydrate(client, {
      shouldDehydrateQuery: (q) => persistable(q, now),
      shouldDehydrateMutation: () => false,
    });
    if (state.queries.length === 0) {
      await Storage.removeItem(QUERY_CACHE_KEY);
      return;
    }
    await Storage.setItem(QUERY_CACHE_KEY, serialise(state, now));
  });
}

/** Forgets the saved cache (a change of who is signed in, an account deletion). */
export function clearPersistedQueryCache(): Promise<void> {
  cleared += 1;
  return serially(() => Storage.removeItem(QUERY_CACHE_KEY));
}

/** Puts the saved cache back into `client`. A copy that cannot be used is removed. Never throws. */
export async function restoreQueryCache(client: QueryClient, now: number = Date.now()): Promise<boolean> {
  const generation = cleared;
  try {
    const raw = await Storage.getItem(QUERY_CACHE_KEY);
    if (generation !== cleared) return false;
    const state = readSaved(raw, now);
    if (!state) {
      if (raw != null) await clearPersistedQueryCache();
      return false;
    }
    hydrate(client, state);
    return true;
  } catch (e) {
    console.warn("Query cache restore failed", e);
    await clearPersistedQueryCache();
    return false;
  }
}

/**
 * Saves the cache whenever a query settles or leaves it, at most once per SAVE_THROTTLE_MS, and at once when the app
 * goes to the background (it may not come back). Returns the stop.
 */
export function persistQueryCache(client: QueryClient): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    void saveQueryCache(client);
  };
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    const settled = event.type === "updated" && event.action.type === "success";
    if (!settled && event.type !== "removed") return;
    timer ??= setTimeout(flush, SAVE_THROTTLE_MS);
  });
  const appState = AppState.addEventListener("change", (s) => {
    if (s !== "active" && timer) flush();
  });
  return () => {
    unsubscribe();
    appState.remove();
    if (timer) clearTimeout(timer);
    timer = null;
  };
}

/**
 * Restores the saved cache into `client`, then keeps it saved. False until the restore is done (or has taken
 * RESTORE_TIMEOUT_MS): the root layout keeps the splash screen up until then, so the first screen draws from it.
 */
export function usePersistedQueryCache(client: QueryClient): boolean {
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    let live = true;
    let stop: (() => void) | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<void>((resolve) => {
      timeout = setTimeout(resolve, RESTORE_TIMEOUT_MS);
    });
    const restore = restoreQueryCache(client);
    void Promise.race([restore, waited]).then(() => {
      if (live) setRestored(true);
    });
    // Saving starts after the restore itself, so a slow restore is never overwritten by an emptier cache.
    void restore.then(() => {
      clearTimeout(timeout);
      if (live) stop = persistQueryCache(client);
    });
    return () => {
      live = false;
      clearTimeout(timeout);
      stop?.();
    };
  }, [client]);
  return restored;
}
