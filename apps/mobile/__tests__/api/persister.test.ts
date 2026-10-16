import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react-native";
import { Storage } from "expo-sqlite/kv-store";
import { createElement, type ReactNode } from "react";

import {
  CACHE_BUSTER,
  MAX_AGE_MS,
  QUERY_CACHE_KEY,
  SAVE_THROTTLE_MS,
  cacheBuster,
  clearPersistedQueryCache,
  persistQueryCache,
  persistable,
  readSaved,
  restoreQueryCache,
  saveQueryCache,
  serialise,
} from "@/lib/api/persister";
import { useConversation } from "@/lib/api/queries/conversations";
import { qk } from "@/lib/api/queries/keys";
import { resetSessionCache } from "@/lib/auth/session";

jest.mock("@/lib/auth/client", () => ({ authClient: {} }));
jest.mock("@/lib/api/client", () => ({
  ...jest.requireActual("@/lib/api/client"),
  apiFetch: jest.fn(async () => ({ id: "c1", messages: [{ role: "user", content: "hi" }] })),
}));

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
const saved = () => Storage.getItemSync(QUERY_CACHE_KEY);

describe("query persister", () => {
  it("keeps settled successes only, unless a query opts out or is past the max age", () => {
    const now = 1_000_000_000;
    const ok = { status: "success", dataUpdatedAt: now - 1000 };
    const q = (state: object, meta?: object, gcTime = MAX_AGE_MS) => ({ state, meta, gcTime }) as never;
    expect(persistable(q(ok), now)).toBe(true);
    expect(persistable(q(ok, undefined, Infinity), now)).toBe(true);
    expect(persistable(q({ ...ok, status: "error" }), now)).toBe(false);
    expect(persistable(q({ ...ok, status: "pending" }), now)).toBe(false);
    expect(persistable(q(ok, { persist: false }), now)).toBe(false);
    expect(persistable(q({ ...ok, dataUpdatedAt: now - MAX_AGE_MS - 1 }), now)).toBe(false);
  });

  it("never keeps a query that asks to be forgotten sooner than the max age (gcTime 0, staleTime Infinity)", async () => {
    const a = client();
    await a.prefetchQuery({ queryKey: qk.conversation("c1"), queryFn: async () => ({ id: "c1" }), gcTime: 0 });
    await a.prefetchQuery({ queryKey: qk.apps, queryFn: async () => ({ apps: [] }), gcTime: MAX_AGE_MS - 1 });
    await saveQueryCache(a);
    expect(saved()).toBeNull();
    a.clear(); // drops the 24 h gc timer, so jest can exit
  });

  it("an open chat in Build (useConversation) is never saved, so a reopened chat is read afresh", async () => {
    const a = client();
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: a }, children);
    const { result, unmount } = renderHook(() => useConversation("c1"), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const query = a.getQueryCache().find({ queryKey: qk.conversation("c1") });
    expect(query?.meta).toEqual({ persist: false });
    await saveQueryCache(a);
    expect(saved()).toBeNull();
    unmount();
  });

  it("tells builds apart by the build number, not only the marketing version", () => {
    expect(cacheBuster("0.1.0", "7", 1)).not.toBe(cacheBuster("0.1.0", "8", 1));
    expect(cacheBuster("0.1.0", "7", 1)).not.toBe(cacheBuster("0.1.0", "7", 2));
    expect(cacheBuster(null, null, 1)).toBe("dev:dev:1");
  });

  it("round-trips the cache into a fresh client, with no mutations", async () => {
    const a = client();
    a.setQueryData(qk.me, { signedIn: true, user: { id: "u1" } });
    a.setQueryData(qk.apps, { apps: [{ slug: "gym" }] });
    a.setQueryData(qk.appData("gym", ["week"]), { cards: [1, 2] });
    await saveQueryCache(a);

    const raw = JSON.parse(saved() ?? "null");
    expect(raw.buster).toBe(CACHE_BUSTER);
    expect(raw.state.mutations).toEqual([]);

    const b = client();
    expect(await restoreQueryCache(b)).toBe(true);
    expect(b.getQueryData(qk.me)).toEqual({ signedIn: true, user: { id: "u1" } });
    expect(b.getQueryData(qk.apps)).toEqual({ apps: [{ slug: "gym" }] });
    expect(b.getQueryData(qk.appData("gym", ["week"]))).toEqual({ cards: [1, 2] });
  });

  it("does not save failed or opted-out queries, and an empty cache removes the saved copy", async () => {
    const a = client();
    a.setQueryData(qk.apps, { apps: [] });
    await saveQueryCache(a);
    expect(saved()).not.toBeNull();

    a.removeQueries();
    await a.prefetchQuery({ queryKey: qk.models, queryFn: () => Promise.reject(new Error("offline")) });
    await a.prefetchQuery({ queryKey: qk.conversations, queryFn: async () => ["x"], meta: { persist: false } });
    await saveQueryCache(a);
    expect(saved()).toBeNull();
  });

  it("drops a copy from another app version, a stale one, or one that will not parse", async () => {
    const now = Date.now();
    const entry = (dataUpdatedAt: number) => ({
      queryKey: ["apps"],
      queryHash: '["apps"]',
      state: { status: "success", data: 1, dataUpdatedAt },
    });
    const wrap = (buster: string, at: number) =>
      JSON.stringify({ buster, savedAt: now, state: { mutations: [], queries: [entry(at)] } });

    expect(readSaved(wrap(CACHE_BUSTER, now), now)?.queries).toHaveLength(1);
    expect(readSaved(wrap("0.0.0:0", now), now)).toBeNull();
    expect(readSaved(wrap(CACHE_BUSTER, now - MAX_AGE_MS - 1), now)).toBeNull();
    expect(readSaved("{not json", now)).toBeNull();
    expect(readSaved("null", now)).toBeNull();

    Storage.setItemSync(QUERY_CACHE_KEY, wrap("0.0.0:0", now));
    const b = client();
    expect(await restoreQueryCache(b)).toBe(false);
    expect(b.getQueryData(qk.apps)).toBeUndefined();
    expect(saved()).toBeNull();
  });

  it("keeps the session's own answer first and the newest answers within the size budget", () => {
    const q = (key: string, at: number, size: number) => ({
      queryKey: [key],
      queryHash: JSON.stringify([key]),
      state: { status: "success", data: "x".repeat(size), dataUpdatedAt: at },
    });
    const state = { mutations: [], queries: [q("old", 1, 400), q("me", 0, 400), q("new", 2, 400)] } as never;
    const kept = JSON.parse(serialise(state, 10, 1000)).state.queries.map((x: { queryHash: string }) => x.queryHash);
    expect(kept).toEqual(['["me"]', '["new"]']);
  });

  it("a clear asked for after a save wins, whatever order the storage finishes in", async () => {
    const a = client();
    a.setQueryData(qk.apps, { apps: [{ slug: "gym" }] });
    const save = saveQueryCache(a);
    const clear = clearPersistedQueryCache();
    await Promise.all([save, clear]);
    expect(saved()).toBeNull();
    expect(await restoreQueryCache(client())).toBe(false);
  });

  it("saves at most once per throttle window while queries settle", async () => {
    jest.useFakeTimers();
    try {
      const a = client();
      const stop = persistQueryCache(a);
      a.setQueryData(qk.apps, { apps: [] });
      a.setQueryData(qk.models, { models: [] });
      expect(Storage.setItem).not.toHaveBeenCalled();
      jest.advanceTimersByTime(SAVE_THROTTLE_MS);
      await jest.runOnlyPendingTimersAsync();
      expect(Storage.setItem).toHaveBeenCalledTimes(1);
      stop();
      a.setQueryData(qk.apps, { apps: [{ slug: "gym" }] });
      jest.advanceTimersByTime(SAVE_THROTTLE_MS * 2);
      expect(Storage.setItem).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it("a change of who is signed in clears the saved copy", async () => {
    const a = client();
    a.setQueryData(qk.apps, { apps: [{ slug: "gym" }] });
    await saveQueryCache(a);
    expect(saved()).not.toBeNull();
    await resetSessionCache(a);
    expect(saved()).toBeNull();
    expect(a.getQueryData(qk.apps)).toBeUndefined();
  });
});
