import { notifyManager, QueryClient, QueryClientProvider, type InfiniteData } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";

import { ApiFailure } from "@/lib/api/client";
import { useHomeNow, type HomeNowResponse } from "@/lib/api/queries/home";
import { qk } from "@/lib/api/queries/keys";
import { useAddRecord, useDeleteRecords, useRestoreRecords } from "@/lib/api/queries/records";
import { flattenRows, useCollectionRows, useComponentRows, type TablePage } from "@/lib/api/queries/rows";
import { PENDING_POLL_MS, useCollectionSummary } from "@/lib/api/queries/summary";
import { useAdoptTemplate, useTemplate, useTemplateSetup, useTemplates } from "@/lib/api/queries/templates";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

// Query's batched notifications land on a timer after a mutation settles; run them inside act.
notifyManager.setNotifyFunction((fn) => act(fn));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;

function respond(status: number, body: unknown) {
  fetchMock.mockResolvedValueOnce(
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    }),
  );
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  return { client, wrapper: Wrapper };
}

const call = (i = 0) => {
  const [url, init] = fetchMock.mock.calls[i] as [string, RequestInit];
  return {
    path: url.replace(/^https?:\/\/[^/]+/, ""),
    method: init.method ?? "GET",
    body: typeof init.body === "string" ? JSON.parse(init.body) : init.body,
  };
};

const row = (id: string) => ({ id, seq: 1, data: {}, source: "form" });
const page = (ids: string[], nextCursor: string | null): TablePage => ({ rows: ids.map(row), nextCursor });

beforeEach(() => fetchMock.mockReset());

describe("rows", () => {
  it("useCollectionRows pages with the server's cursor; flattenRows keeps order and identity", async () => {
    respond(200, page(["a", "b"], "c 2"));
    respond(200, page(["c"], null));
    const { wrapper } = setup();
    const { result } = renderHook(() => useCollectionRows("col1"), { wrapper });
    await waitFor(() => expect(result.current.hasNextPage).toBe(true));
    await act(() => result.current.fetchNextPage());
    await waitFor(() => expect(result.current.data?.pages).toHaveLength(2));
    expect(call(0).path).toBe("/api/collections/col1/rows");
    expect(call(1).path).toBe("/api/collections/col1/rows?cursor=c%202");
    const rows = flattenRows(result.current.data);
    expect(rows.map((r) => r.id)).toEqual(["a", "b", "c"]);
    expect(flattenRows(result.current.data)).toBe(rows);
    expect(flattenRows(undefined)).toEqual([]);
  });

  it("useComponentRows sends the page filters with every page", async () => {
    respond(200, page(["a"], "n"));
    respond(200, page(["b"], null));
    const { wrapper } = setup();
    const { result } = renderHook(() => useComponentRows("t1", ["week"]), { wrapper });
    await waitFor(() => expect(result.current.hasNextPage).toBe(true));
    await act(() => result.current.fetchNextPage());
    await waitFor(() => expect(result.current.hasNextPage).toBe(false));
    expect(call(0).path).toBe("/api/components/t1/rows?f=week");
    expect(call(1).path).toBe("/api/components/t1/rows?cursor=n&f=week");
  });

  it("a search shows nothing found yet on its first words, and keeps what it found while later words are read", async () => {
    respond(200, page(["a", "b", "c"], null));
    const { wrapper } = setup();
    const { result, rerender } = renderHook(
      ({ q }: { q: string }) => useCollectionRows("col1", { q, enabled: q !== "" }),
      {
        wrapper,
        initialProps: { q: "" },
      },
    );
    const all = renderHook(() => useCollectionRows("col1"), { wrapper });
    await waitFor(() => expect(all.result.current.data?.pages).toHaveLength(1));
    let answer: (r: Response) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => (answer = r)));
    rerender({ q: "a" });
    // Not the whole table under the first letter.
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await act(async () =>
      answer(
        new Response(JSON.stringify(page(["a"], null)), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    await waitFor(() => expect(flattenRows(result.current.data).map((r) => r.id)).toEqual(["a"]));
    fetchMock.mockImplementationOnce(() => new Promise<Response>(() => {}));
    rerender({ q: "ab" });
    expect(flattenRows(result.current.data).map((r) => r.id)).toEqual(["a"]);
  });

  it("an empty id asks for nothing", () => {
    const { wrapper } = setup();
    renderHook(() => useCollectionRows(""), { wrapper });
    renderHook(() => useCollectionSummary(""), { wrapper });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("summary", () => {
  it("reads total and pending; polls only while entries are pending", async () => {
    respond(200, { total: 3, pending: [{ captureId: "k", transcript: "two eggs" }] });
    const { client, wrapper } = setup();
    const { result } = renderHook(() => useCollectionSummary("col1"), { wrapper });
    await waitFor(() => expect(result.current.data?.total).toBe(3));
    expect(call().path).toBe("/api/collections/col1/summary");
    const query = client.getQueryCache().find({ queryKey: qk.collectionSummary("col1") });
    const interval = (query?.options as { refetchInterval: (q: unknown) => unknown }).refetchInterval;
    expect(interval(query)).toBe(PENDING_POLL_MS);
    expect(interval({ state: { data: { total: 4, pending: [] } } })).toBe(false);
  });
});

describe("records", () => {
  it("useAddRecord posts the entry and invalidates the collection, apps and components", async () => {
    respond(200, { ok: true, id: "r1" });
    const { client, wrapper } = setup();
    client.setQueryData(qk.collectionSummary("col1"), { total: 0, pending: [] });
    client.setQueryData(qk.appData("gym"), { components: {} });
    client.setQueryData(qk.componentData("c1"), { data: 1 });
    client.setQueryData(qk.collectionSummary("other"), { total: 9, pending: [] });
    const { result } = renderHook(() => useAddRecord(), { wrapper });
    await act(() => result.current.mutateAsync({ collectionId: "col1", data: { weight: 80 } }));
    expect(call()).toMatchObject({
      path: "/api/records",
      method: "POST",
      body: { collectionId: "col1", data: { weight: 80 } },
    });
    const stale = (key: readonly unknown[]) => client.getQueryState(key)?.isInvalidated;
    expect(stale(qk.collectionSummary("col1"))).toBe(true);
    expect(stale(qk.appData("gym"))).toBe(true);
    expect(stale(qk.componentData("c1"))).toBe(true);
    expect(stale(qk.collectionSummary("other"))).toBe(false);
  });

  it("a rejected entry throws with every validation message", async () => {
    respond(400, { ok: false, errors: ["Weight: must be a number", "Date: not a date"] });
    const { wrapper } = setup();
    const { result } = renderHook(() => useAddRecord(), { wrapper });
    let error: unknown;
    await act(() =>
      result.current.mutateAsync({ collectionId: "col1", data: { weight: "x" } }).catch((e) => (error = e)),
    );
    expect(error).toBeInstanceOf(ApiFailure);
    expect((error as ApiFailure).message).toBe("Weight: must be a number");
    expect((error as ApiFailure).errors).toEqual(["Weight: must be a number", "Date: not a date"]);
  });

  it("useDeleteRecords hides the rows from every table at once and returns the undo batch", async () => {
    const { client, wrapper } = setup();
    client.setQueryData(qk.collectionRows("col1"), { pages: [page(["a", "b"], null)], pageParams: [null] });
    client.setQueryData(qk.componentRows("t1"), { pages: [page(["b", "x"], null)], pageParams: [null] });
    let resolve: (r: Response) => void = () => {};
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (resolve = r)));
    const { result } = renderHook(() => useDeleteRecords("col1"), { wrapper });
    let done: Promise<unknown> = Promise.resolve();
    act(() => {
      done = result.current.mutateAsync(["b"]);
    });
    const ids = (key: readonly unknown[]) =>
      flattenRows(client.getQueryData<InfiniteData<TablePage, string | null>>(key)).map((r) => r.id);
    await waitFor(() => expect(ids(qk.collectionRows("col1"))).toEqual(["a"]));
    expect(ids(qk.componentRows("t1"))).toEqual(["x"]);
    resolve(new Response(JSON.stringify({ batchId: "batch-1", count: 1 }), { status: 200 }));
    await act(async () => {
      await expect(done).resolves.toEqual({ batchId: "batch-1", count: 1 });
    });
    expect(call(0)).toMatchObject({
      path: "/api/collections/col1/records/delete",
      method: "POST",
      body: { ids: ["b"] },
    });
  });

  it("a refused delete puts the rows back", async () => {
    const { client, wrapper } = setup();
    client.setQueryData(qk.collectionRows("col1"), { pages: [page(["a", "b"], null)], pageParams: [null] });
    respond(404, { error: "Those entries were not found." });
    const { result } = renderHook(() => useDeleteRecords("col1"), { wrapper });
    await act(() => result.current.mutateAsync(["b"]).catch(() => {}));
    const data = client.getQueryData<InfiniteData<TablePage, string | null>>(qk.collectionRows("col1"));
    expect(flattenRows(data).map((r) => r.id)).toEqual(["a", "b"]);
    await waitFor(() => expect(result.current.error).toBeInstanceOf(ApiFailure));
  });

  it("useRestoreRecords posts the batch and refreshes the collection", async () => {
    respond(200, { restored: 2 });
    const { client, wrapper } = setup();
    client.setQueryData(qk.collectionSummary("col1"), { total: 0, pending: [] });
    const { result } = renderHook(() => useRestoreRecords("col1"), { wrapper });
    await act(async () => {
      await expect(result.current.mutateAsync("batch-1")).resolves.toEqual({ restored: 2 });
    });
    expect(call()).toMatchObject({ path: "/api/records/restore", method: "POST", body: { batchId: "batch-1" } });
    expect(client.getQueryState(qk.collectionSummary("col1"))?.isInvalidated).toBe(true);
  });
});

describe("templates", () => {
  it("useTemplates keys the summary and detail lists apart; useTemplate reads one", async () => {
    respond(200, { templates: [], mine: [] });
    respond(200, { templates: [{ slug: "gym" }], mine: [] });
    respond(200, { template: { slug: "gym" }, warnings: [] });
    const { wrapper } = setup();
    const list = renderHook(() => useTemplates(), { wrapper });
    await waitFor(() => expect(list.result.current.isSuccess).toBe(true));
    const detail = renderHook(() => useTemplates({ detail: true }), { wrapper });
    await waitFor(() => expect(detail.result.current.data?.templates).toHaveLength(1));
    const one = renderHook(() => useTemplate("gym"), { wrapper });
    await waitFor(() => expect(one.result.current.isSuccess).toBe(true));
    expect([call(0).path, call(1).path, call(2).path]).toEqual([
      "/api/templates",
      "/api/templates?detail=1",
      "/api/templates/gym",
    ]);
  });

  it("adopt refreshes the apps and Home, and leaves the lists (no adoption count since round 93)", async () => {
    const { client, wrapper } = setup();
    client.setQueryData(qk.apps, { apps: [] });
    client.setQueryData(qk.homeNow, { day: "2026-12-02", entries: [], cards: [] });
    client.setQueryData(qk.templateList(), { templates: [], mine: [] });
    respond(201, { slug: "gym-2", name: "Gym 2" });
    const adopt = renderHook(() => useAdoptTemplate(), { wrapper });
    await act(async () => {
      await expect(adopt.result.current.mutateAsync("gym")).resolves.toEqual({ slug: "gym-2", name: "Gym 2" });
    });
    expect(call(0)).toMatchObject({ path: "/api/templates/gym/adopt", method: "POST" });
    expect(client.getQueryState(qk.apps)?.isInvalidated).toBe(true);
    expect(client.getQueryState(qk.homeNow)?.isInvalidated).toBe(true);
    expect(client.getQueryState(qk.templateList())?.isInvalidated).toBe(false);
  });

  it("setup reads Home again while Home stays mounted under it, so the new app's poster has its card", async () => {
    const { client, wrapper } = setup();
    const before: HomeNowResponse = { day: "2026-12-02", entries: [], cards: [] };
    const card = {
      appSlug: "expenses",
      appName: "Expenses",
      templateSlug: "personal-finance",
      figure: "RM 0",
      caption: "spent today",
      pill: null,
    };
    respond(200, before);
    // Home's apps page, mounted under the template's screens (another app was already on it).
    const home = renderHook(() => useHomeNow(), { wrapper });
    await waitFor(() => expect(home.result.current.data).toEqual(before));
    respond(201, { slug: "expenses", name: "Expenses" });
    respond(200, { ...before, cards: [card] });
    const start = renderHook(() => useTemplateSetup("personal-finance"), { wrapper });
    await act(async () => {
      await start.result.current.mutateAsync({ answers: {}, clientKey: "key-12345" });
    });
    expect(call(1)).toMatchObject({ path: "/api/templates/personal-finance/setup", method: "POST" });
    // Read again before Start lands on the Shelf: the poster is never drawn without its figure.
    expect(call(2).path).toBe("/api/home/now");
    expect(client.getQueryData<HomeNowResponse>(qk.homeNow)?.cards).toEqual([card]);
    await waitFor(() => expect(home.result.current.data?.cards).toEqual([card]));
  });
});
