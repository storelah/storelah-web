import { notifyManager, QueryClient, QueryClientProvider, type InfiniteData } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";

import { ApiFailure } from "@/lib/api/client";
import { useConversation } from "@/lib/api/queries/conversations";
import { qk } from "@/lib/api/queries/keys";
import { pickModel, quotaOf, useModels, type Models } from "@/lib/api/queries/models";
import { useAddRecord, useDeleteRecords, useRestoreRecords } from "@/lib/api/queries/records";
import { flattenRows, useCollectionRows, useComponentRows, type TablePage } from "@/lib/api/queries/rows";
import { PENDING_POLL_MS, useCollectionSummary } from "@/lib/api/queries/summary";
import {
  useAdoptTemplate,
  useCreateTemplate,
  useDeleteTemplate,
  usePublishTemplate,
  useTemplate,
  useTemplates,
  useUnpublishTemplate,
} from "@/lib/api/queries/templates";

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
    renderHook(() => useConversation(null), { wrapper });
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

  it("adopt refreshes the apps and the lists; publish and unpublish merge the status into the cached detail", async () => {
    const { client, wrapper } = setup();
    client.setQueryData(qk.apps, { apps: [] });
    client.setQueryData(qk.templateList(), { templates: [], mine: [] });
    const spec = { collections: [{ name: "Workouts" }] };
    client.setQueryData(qk.template("gym"), { template: { slug: "gym", status: "draft", spec }, warnings: ["w"] });
    respond(201, { slug: "gym-2", name: "Gym 2" });
    const adopt = renderHook(() => useAdoptTemplate(), { wrapper });
    await act(async () => {
      await expect(adopt.result.current.mutateAsync("gym")).resolves.toEqual({ slug: "gym-2", name: "Gym 2" });
    });
    expect(call(0)).toMatchObject({ path: "/api/templates/gym/adopt", method: "POST" });
    expect(client.getQueryState(qk.apps)?.isInvalidated).toBe(true);
    expect(client.getQueryState(qk.templateList())?.isInvalidated).toBe(true);

    // The real routes answer a summary: the new status, no spec and no warnings.
    respond(200, { template: { slug: "gym", status: "published" } });
    const publish = renderHook(() => usePublishTemplate(), { wrapper });
    await act(() => publish.result.current.mutateAsync("gym"));
    expect(call(1)).toMatchObject({ path: "/api/templates/gym/publish", method: "POST" });
    expect(client.getQueryData(qk.template("gym"))).toEqual({
      template: { slug: "gym", status: "published", spec },
      warnings: ["w"],
    });

    respond(200, { template: { slug: "gym", status: "draft" } });
    const unpublish = renderHook(() => useUnpublishTemplate(), { wrapper });
    await act(() => unpublish.result.current.mutateAsync("gym"));
    expect(call(2)).toMatchObject({ path: "/api/templates/gym/unpublish", method: "POST" });
    expect(client.getQueryData(qk.template("gym"))).toEqual({
      template: { slug: "gym", status: "draft", spec },
      warnings: ["w"],
    });

    // A detail never opened is not invented from a summary.
    respond(200, { template: { slug: "other", status: "published" } });
    await act(() => publish.result.current.mutateAsync("other"));
    expect(client.getQueryData(qk.template("other"))).toBeUndefined();
  });

  it("delete drops the cached detail; create seeds it and surfaces every export error", async () => {
    const { client, wrapper } = setup();
    client.setQueryData(qk.template("old"), { template: { slug: "old" } });
    respond(200, { ok: true });
    const del = renderHook(() => useDeleteTemplate(), { wrapper });
    await act(() => del.result.current.mutateAsync("old"));
    expect(call(0)).toMatchObject({ path: "/api/templates/old", method: "DELETE" });
    expect(client.getQueryData(qk.template("old"))).toBeUndefined();

    respond(201, { template: { slug: "mine" }, warnings: ["w"], skipped: [] });
    respond(400, { error: "This app would not make a working template.", errors: ["No collections", "No cards"] });
    const create = renderHook(() => useCreateTemplate(), { wrapper });
    await act(() => create.result.current.mutateAsync({ appSlug: "gym", name: "Mine" }));
    expect(call(1)).toMatchObject({ path: "/api/templates", method: "POST", body: { appSlug: "gym", name: "Mine" } });
    expect(client.getQueryData(qk.template("mine"))).toEqual({ template: { slug: "mine" }, warnings: ["w"] });
    let error: unknown;
    await act(() => create.result.current.mutateAsync({ appSlug: "empty" }).catch((e) => (error = e)));
    expect((error as ApiFailure).errors).toEqual(["No collections", "No cards"]);
  });
});

describe("conversations and models", () => {
  it("useConversation reads one chat; a 404 is an error", async () => {
    respond(200, { id: "c1", title: "Gym", templateSlug: null, messages: [{ id: "m" }] });
    respond(404, { error: "Conversation not found" });
    const { wrapper } = setup();
    const ok = renderHook(() => useConversation("c1"), { wrapper });
    await waitFor(() => expect(ok.result.current.data?.messages).toHaveLength(1));
    const gone = renderHook(() => useConversation("c2"), { wrapper });
    await waitFor(() => expect(gone.result.current.isError).toBe(true));
    expect([call(0).path, call(1).path]).toEqual(["/api/conversations/c1", "/api/conversations/c2"]);
    expect((gone.result.current.error as ApiFailure).status).toBe(404);
  });

  it("useModels reads the offer and quotas", async () => {
    const offer: Models = {
      models: ["qwen-max", "qwen-plus"],
      default: "qwen-plus",
      quotas: [{ id: "qwen-max", used: 10, left: 0, exhausted: true }],
    };
    respond(200, offer);
    const { wrapper } = setup();
    const { result } = renderHook(() => useModels(), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual(offer));
    expect(call().path).toBe("/api/models");
    expect(quotaOf(result.current.data, "qwen-max")?.exhausted).toBe(true);
    expect(quotaOf(result.current.data, "qwen-plus")).toBeUndefined();
  });

  it("pickModel keeps a saved choice still on offer, else the default, else the first", () => {
    const offer: Models = { models: ["a", "b"], default: "b", quotas: [] };
    expect(pickModel(offer, "a")).toBe("a");
    expect(pickModel(offer, "gone")).toBe("b");
    expect(pickModel({ ...offer, default: null }, null)).toBe("a");
    expect(pickModel({ models: [], default: null, quotas: [] }, "a")).toBeUndefined();
    expect(pickModel(undefined, "a")).toBeUndefined();
  });
});
