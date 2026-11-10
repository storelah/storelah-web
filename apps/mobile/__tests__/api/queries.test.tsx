import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";

import { donePatch, flagItem, flagRule, undonePatch } from "@storelah/shared/records/mark-done";
import type { WidgetData } from "@storelah/shared/widgets/data";
import { openLeft } from "@storelah/shared/widgets/derive";

import { ApiFailure } from "@/lib/api/client";
import { useAppBundle, useApps } from "@/lib/api/queries/apps";
import { serverNow, unsavedOf, useCaptures, useUnsavedCount } from "@/lib/api/queries/captures";
import { useComponentData, useOverviewData } from "@/lib/api/queries/data";
import { useAddColumn, useRemoveColumn } from "@/lib/api/queries/fields";
import { qk } from "@/lib/api/queries/keys";
import { useMe } from "@/lib/api/queries/me";
import { useHomeNow } from "@/lib/api/queries/home";
import { useDeleteRecords, useUpdateRecord } from "@/lib/api/queries/records";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;

function respond(status: number, body: unknown) {
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  );
}

function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

const call = (i = 0) => {
  const [url, init] = fetchMock.mock.calls[i] as [string, RequestInit];
  return { path: url.replace(/^https?:\/\/[^/]+/, ""), headers: new Headers(init.headers) };
};

beforeEach(() => fetchMock.mockReset());

describe("query hooks", () => {
  it("useMe: GET /api/me with the session cookie and x-client", async () => {
    respond(200, { signedIn: true });
    const { result } = renderHook(() => useMe(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(call().path).toBe("/api/me");
    expect(call().headers.get("cookie")).toBe("storelah.session=abc");
    expect(call().headers.get("x-client")).toBe("ios");
  });

  it("useApps and useAppBundle hit /api/apps and /api/apps/:slug", async () => {
    respond(200, { apps: [] });
    respond(200, { app: { slug: "my gym" } });
    const w = wrapper();
    const apps = renderHook(() => useApps(), { wrapper: w });
    await waitFor(() => expect(apps.result.current.data).toEqual({ apps: [] }));
    const bundle = renderHook(() => useAppBundle("my gym"), { wrapper: w });
    await waitFor(() => expect(bundle.result.current.isSuccess).toBe(true));
    expect([call(0).path, call(1).path]).toEqual(["/api/apps", "/api/apps/my%20gym"]);
  });

  it("useOverviewData and useComponentData pass the filters as repeated ?f=", async () => {
    respond(200, { components: {}, today: "2026-10-15", filters: [] });
    respond(200, { type: "kpi", version: 1, data: 3, today: "2026-10-15", filters: [] });
    const w = wrapper();
    const overview = renderHook(() => useOverviewData("gym", ["week", "a b"]), { wrapper: w });
    await waitFor(() => expect(overview.result.current.isSuccess).toBe(true));
    const one = renderHook(() => useComponentData("c1"), { wrapper: w });
    await waitFor(() => expect(one.result.current.data?.data).toBe(3));
    expect(call(0).path).toBe("/api/apps/gym/data?f=week&f=a%20b");
    expect(call(1).path).toBe("/api/components/c1/data");
  });

  it("useCaptures pages with the server's cursor; serverNow reads the first page", async () => {
    respond(200, { rows: [{ id: "1" }], nextCursor: "cur 2", now: "2026-10-15T10:00:00Z" });
    respond(200, { rows: [{ id: "2" }], nextCursor: null, now: "2026-10-15T10:00:05Z" });
    const { result } = renderHook(() => useCaptures({ app: "gym" }), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.hasNextPage).toBe(true));
    await act(() => result.current.fetchNextPage());
    await waitFor(() => expect(result.current.data?.pages).toHaveLength(2));
    expect(call(0).path).toBe("/api/captures?app=gym");
    expect(call(1).path).toBe("/api/captures?cursor=cur%202&app=gym");
    expect(result.current.hasNextPage).toBe(false);
    expect(serverNow(result.current.data)).toBe("2026-10-15T10:00:00Z");
    expect(serverNow(undefined)).toBeUndefined();
  });

  it("useUnsavedCount reads the server's count from the whole log's first page", async () => {
    respond(200, { rows: [{ id: "1", status: "saved" }], nextCursor: null, now: "2026-10-15T10:00:00Z", unsaved: 2 });
    const { result } = renderHook(() => useUnsavedCount(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current).toBe(2));
    expect(call(0).path).toBe("/api/notifications");
  });

  it("unsavedOf counts the loaded held rows from a server that sends no count, and is zero before a load", () => {
    const page = (statuses: string[]) => ({
      rows: statuses.map((status, n) => ({ id: String(n), status })),
      nextCursor: null,
    });
    const data = {
      pages: [page(["needs_confirmation", "saved"]), page(["needs_confirmation"])],
      pageParams: [null, "c"],
    };
    expect(unsavedOf(data as unknown as Parameters<typeof unsavedOf>[0])).toBe(2);
    const counted = { pages: [{ ...page(["saved"]), unsaved: 0 }], pageParams: [null] };
    expect(unsavedOf(counted as unknown as Parameters<typeof unsavedOf>[0])).toBe(0);
    expect(unsavedOf(undefined)).toBe(0);
  });

  it("a 401 surfaces as an ApiFailure with action signIn", async () => {
    respond(401, { error: "Sign in to continue." });
    const { result } = renderHook(() => useApps(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBeInstanceOf(ApiFailure);
    expect((result.current.error as ApiFailure).action).toBe("signIn");
  });

  it("keys nest, so invalidating an app reaches its data", () => {
    expect(qk.appData("gym", ["x"]).slice(0, 2)).toEqual([...qk.app("gym")]);
    expect(qk.captures()).toEqual(["captures", null]);
  });
});

describe("column changes", () => {
  it.each([
    ["adding", (slug: string) => useAddColumn(slug, "c1"), { label: "Notes", type: "text" }],
    ["removing", (slug: string) => useRemoveColumn(slug, "c1"), "f1"],
  ] as const)(
    "%s a column refetches the apps grid (its card's headers), not the other apps' bundles",
    async (_n, hook, arg) => {
      respond(200, { ok: true });
      const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
      for (const key of [qk.apps, qk.app("gym"), qk.app("reads")]) client.setQueryData(key, {});
      const { result } = renderHook(() => hook("gym"), {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      });
      await act(async () => {
        await (result.current.mutateAsync as (v: unknown) => Promise<unknown>)(arg);
      });
      // The mutation's own state lands in a later tick; waiting for it keeps that render inside act.
      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      const stale = (key: readonly unknown[]) => client.getQueryState(key)?.isInvalidated;
      expect([stale(qk.apps), stale(qk.app("gym")), stale(qk.app("reads"))]).toEqual([true, true, false]);
    },
  );
});

describe("useUpdateRecord: a change shown at once in the collection's cached pages", () => {
  const row = (id: string, done: boolean) => ({ id, seq: 1, source: "form", data: { title: id, done } });
  const pages = () => ({
    pages: [
      { rows: [row("a", false), row("b", false)], nextCursor: "c1" },
      { rows: [row("x", false)], nextCursor: null },
    ],
    pageParams: [null, "c1"],
  });
  type Pages = ReturnType<typeof pages>;
  function setup() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    client.setQueryData(qk.collectionRows("col1"), pages());
    const hook = renderHook(() => useUpdateRecord(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    const rows = () => client.getQueryData<Pages>(qk.collectionRows("col1"))!.pages.flatMap((p) => p.rows);
    return { client, hook, rows };
  }

  it("sends an entry's changes in the order made: a quick Undo waits for the tick's slow request", async () => {
    const { hook, rows } = setup();
    const ok = () =>
      new Response(JSON.stringify({ ok: true, id: "x" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    let answerTick!: (r: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (answerTick = r)));
    fetchMock.mockImplementation(async () => ok());
    let tick!: Promise<unknown>;
    let undo!: Promise<unknown>;
    act(() => {
      tick = hook.result.current.mutateAsync({ id: "x", collectionId: "col1", data: { done: true } });
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    act(() => {
      undo = hook.result.current.mutateAsync({ id: "x", collectionId: "col1", data: { done: false } });
    });
    // Shown open at once, but its request waits for the tick's.
    await waitFor(() => expect(rows().find((r) => r.id === "x")?.data.done).toBe(false));
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      answerTick(ok());
      await tick;
      await undo;
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const body = (i: number) => JSON.parse(String((fetchMock.mock.calls[i] as [string, RequestInit])[1].body));
    expect([body(0).data.done, body(1).data.done]).toEqual([true, false]);
  });

  it("patches the row in the pages before the server answers; the other rows stay, and Undo opens it again", async () => {
    const { hook, rows } = setup();
    let answer!: (r: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (answer = r)));
    let pending!: Promise<unknown>;
    act(() => {
      pending = hook.result.current.mutateAsync({ id: "x", collectionId: "col1", data: { done: true } });
    });
    await waitFor(() => expect(rows().find((r) => r.id === "x")?.data.done).toBe(true));
    expect(rows().map((r) => [r.id, r.data.done])).toEqual([
      ["a", false],
      ["b", false],
      ["x", true],
    ]);
    await act(async () => {
      answer(
        new Response(JSON.stringify({ ok: true, id: "x" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
      await pending;
    });
    // Nothing observes the pages here, so the invalidation leaves them as patched: the other rows are still there.
    expect(rows().map((r) => r.id)).toEqual(["a", "b", "x"]);
    // Undo: the undone patch puts it back open.
    respond(200, { ok: true, id: "x" });
    await act(async () => {
      await hook.result.current.mutateAsync({ id: "x", collectionId: "col1", data: { done: false } });
    });
    expect(rows().find((r) => r.id === "x")?.data.done).toBe(false);
  });

  it("puts the pages back when the server refuses", async () => {
    const { hook, rows } = setup();
    respond(422, { ok: false, error: "Not valid", errors: [] });
    await act(async () => {
      await hook.result.current
        .mutateAsync({ id: "x", collectionId: "col1", data: { done: true } })
        .catch(() => undefined);
    });
    expect(rows().find((r) => r.id === "x")?.data.done).toBe(false);
  });
});

describe("Home's apps page: GET /api/home/now", () => {
  const line = (id: string, recordId: string | null, doneField: string | null = "done") => ({
    id,
    appSlug: "todo",
    appName: "To-do",
    emoji: "📝",
    rule: "today",
    kind: "today",
    when: "8 pm",
    late: false,
    subject: id,
    detail: "Work",
    recordId,
    doneField,
  });
  const body = () => ({
    day: "2026-11-15",
    entries: [line("deck", "r1"), line("mum", "r2"), line("over", null, null)],
    cards: [],
  });
  function setup() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    client.setQueryData(qk.homeNow, body());
    const wrap = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const lines = () => client.getQueryData<ReturnType<typeof body>>(qk.homeNow)!.entries.map((e) => e.id);
    return { client, wrap, lines };
  }

  it("useHomeNow reads GET /api/home/now", async () => {
    respond(200, body());
    const { result } = renderHook(() => useHomeNow(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(call().path).toBe("/api/home/now");
    expect(result.current.data?.entries).toHaveLength(3);
  });

  it("a tick takes its line off at once, and a refusal puts it back", async () => {
    const { wrap, lines } = setup();
    const hook = renderHook(() => useUpdateRecord(), { wrapper: wrap });
    let answer!: (r: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (answer = r)));
    let pending!: Promise<unknown>;
    act(() => {
      pending = hook.result.current
        .mutateAsync({ id: "r1", collectionId: "work", data: { done: true } })
        .catch(() => undefined);
    });
    await waitFor(() => expect(lines()).toEqual(["mum", "over"]));
    await act(async () => {
      answer(
        new Response(JSON.stringify({ ok: false, error: "No" }), {
          status: 422,
          headers: { "content-type": "application/json" },
        }),
      );
      await pending;
    });
    expect(lines()).toEqual(["deck", "mum", "over"]);
  });

  it("an edit that isn't a tick leaves the lines, and a delete takes its line off", async () => {
    const { client, wrap, lines } = setup();
    const update = renderHook(() => useUpdateRecord(), { wrapper: wrap });
    respond(200, { ok: true, id: "r1" });
    await act(async () => {
      await update.result.current.mutateAsync({ id: "r1", collectionId: "work", data: { what: "Deck v2" } });
    });
    expect(lines()).toEqual(["deck", "mum", "over"]);
    client.setQueryData(qk.homeNow, body());
    const del = renderHook(() => useDeleteRecords("personal"), { wrapper: wrap });
    let answer!: (r: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (answer = r)));
    let pending!: Promise<unknown>;
    act(() => {
      pending = del.result.current.mutateAsync(["r2"]);
    });
    await waitFor(() => expect(lines()).toEqual(["deck", "over"]));
    await act(async () => {
      answer(
        new Response(JSON.stringify({ batchId: "b", count: 1 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
      await pending;
    });
  });
});

describe("useUpdateRecord: overlapping changes take back only their own row", () => {
  const row = (id: string) => ({ id, seq: 1, source: "form", data: { title: id, done: false, done_at: null } });
  const item = (id: string) => ({ id, title: id, due: null, time: null, done: false, doneAt: null });
  type Pages = { pages: { rows: ReturnType<typeof row>[] }[] };
  type Board = { kind: "item_board"; items: (ReturnType<typeof item> & { ticked?: boolean })[] };
  function setup() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    client.setQueryData(qk.collectionRows("col1"), {
      pages: [{ rows: [row("x"), row("y")], nextCursor: null }],
      pageParams: [null],
    });
    client.setQueryData(qk.appData("todo", []), {
      components: { w: { ok: true, data: { kind: "item_board", items: [item("x"), item("y")], total: 2, any: true } } },
      today: "2026-10-21",
      filters: [],
    });
    const wrap = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const a = renderHook(() => useUpdateRecord(), { wrapper: wrap });
    const b = renderHook(() => useUpdateRecord(), { wrapper: wrap });
    const pageDone = () =>
      Object.fromEntries(
        client.getQueryData<Pages>(qk.collectionRows("col1"))!.pages[0].rows.map((r) => [r.id, r.data.done]),
      );
    const boardDone = () =>
      Object.fromEntries(
        client
          .getQueryData<{ components: { w: { data: Board } } }>(qk.appData("todo", []))!
          .components.w.data.items.map((i) => [i.id, [i.done, i.ticked ?? false]]),
      );
    const rowsInvalidated = () => client.getQueryState(qk.collectionRows("col1"))?.isInvalidated;
    // How many times the collection was read again (invalidateRecords invalidates it by its prefix).
    const invalidate = jest.spyOn(client, "invalidateQueries");
    const reads = () =>
      invalidate.mock.calls.filter(
        ([f]) => JSON.stringify((f as { queryKey?: unknown })?.queryKey) === JSON.stringify(qk.collection("col1")),
      ).length;
    return { a, b, pageDone, boardDone, rowsInvalidated, reads };
  }
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const tick = (id: string) => ({
    id,
    collectionId: "col1",
    data: { done: true, done_at: "2026-10-21T10:00:00+08:00" },
    item: { done: true, doneAt: "2026-10-21T10:00:00+08:00" },
  });

  it("X refused while Y goes through: Y stays done in the pages and the Overview, X goes back; one read, after the last", async () => {
    const { a, b, pageDone, boardDone, rowsInvalidated, reads } = setup();
    let answerX!: (r: Response) => void;
    let answerY!: (r: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (answerX = r)));
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (answerY = r)));
    let px!: Promise<unknown>;
    let py!: Promise<unknown>;
    act(() => {
      px = a.result.current.mutateAsync(tick("x")).catch(() => "refused");
    });
    await waitFor(() => expect(pageDone().x).toBe(true));
    act(() => {
      py = b.result.current.mutateAsync(tick("y"));
    });
    await waitFor(() => expect(pageDone()).toEqual({ x: true, y: true }));
    await act(async () => {
      answerX(reply(422, { ok: false, error: "Not valid", errors: [] }));
      await px;
    });
    expect(pageDone()).toEqual({ x: false, y: true });
    expect(boardDone()).toEqual({ x: [false, false], y: [true, true] });
    // Y is still on its way: X's settling does not read the table again (that read could take Y's tick back).
    expect(rowsInvalidated()).toBe(false);
    await act(async () => {
      answerY(reply(200, { ok: true, id: "y" }));
      await py;
    });
    expect(pageDone()).toEqual({ x: false, y: true });
    expect(rowsInvalidated()).toBe(true);
    expect(reads()).toBe(1);
  });

  it("both refused: both go back, and the collection is read again once", async () => {
    const { a, b, pageDone, boardDone, rowsInvalidated, reads } = setup();
    respond(422, { ok: false, error: "Not valid", errors: [] });
    respond(422, { ok: false, error: "Not valid", errors: [] });
    await act(async () => {
      await Promise.all([
        a.result.current.mutateAsync(tick("x")).catch(() => undefined),
        b.result.current.mutateAsync(tick("y")).catch(() => undefined),
      ]);
    });
    expect(pageDone()).toEqual({ x: false, y: false });
    expect(boardDone()).toEqual({ x: [false, false], y: [false, false] });
    expect(rowsInvalidated()).toBe(true);
    expect(reads()).toBe(1);
  });

  it.each([200, 422])(
    "two changes answered in the same task (%i): the collection is read again exactly once",
    async (status) => {
      const { a, b, rowsInvalidated, reads } = setup();
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      const body = status === 200 ? { ok: true, id: "x" } : { ok: false, error: "Not valid", errors: [] };
      fetchMock.mockImplementation(() => gate.then(() => reply(status, body)));
      let both!: Promise<unknown>;
      act(() => {
        both = Promise.all([
          a.result.current.mutateAsync(tick("x")).catch(() => undefined),
          b.result.current.mutateAsync(tick("y")).catch(() => undefined),
        ]);
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });
      expect(reads()).toBe(0);
      await act(async () => {
        release();
        await both;
      });
      expect(rowsInvalidated()).toBe(true);
      expect(reads()).toBe(1);
    },
  );
});

describe("useUpdateRecord with the band's check: the sheet's to-do card shows it at once", () => {
  it("a check with flagItem marks the item done in the cached Overview (one fewer left), and Undo opens it again", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    const open = (id: string) => ({ id, title: id, due: "2026-10-21", time: null, done: false, doneAt: null });
    client.setQueryData(qk.appData("todo", []), {
      components: { w: { ok: true, data: { kind: "open_items", items: [open("x"), open("y")], total: 2, any: true } } },
      today: "2026-10-21",
      filters: [],
    });
    const hook = renderHook(() => useUpdateRecord(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    type Open = Extract<WidgetData, { items: unknown }>;
    const card = () =>
      client.getQueryData<{ components: { w: { data: Open } } }>(qk.appData("todo", []))!.components.w.data;
    const rule = flagRule({ doneField: "done", doneAtField: "done_at" })!;
    // The band's check (TodayCard markDone): the patch, and the item it leaves.
    const data = donePatch(rule, "2026-10-21T10:00:00+08:00");
    let answer!: (r: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (answer = r)));
    let pending!: Promise<unknown>;
    act(() => {
      pending = hook.result.current.mutateAsync({ id: "x", collectionId: "col1", data, item: flagItem(rule, data) });
    });
    // Before the server answers: done in the sheet's card, one fewer left.
    await waitFor(() => expect(card().items[0].done).toBe(true));
    expect(card().items[0].doneAt).toBe("2026-10-21T10:00:00+08:00");
    expect(openLeft(card())).toBe(1);
    await act(async () => {
      answer(
        new Response(JSON.stringify({ ok: true, id: "x" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
      await pending;
    });
    // Undo (TodayCard onUndo): open again at once.
    const back = undonePatch(rule, null);
    respond(200, { ok: true, id: "x" });
    await act(async () => {
      await hook.result.current.mutateAsync({ id: "x", collectionId: "col1", data: back, item: flagItem(rule, back) });
    });
    expect([card().items[0].done, card().items[0].doneAt]).toEqual([false, null]);
    expect(openLeft(card())).toBe(2);
  });
});

describe("useUpdateRecord on To-do's cards and lists", () => {
  const todo = (id: string, done: boolean) => ({ id, data: { what: id, done } });
  const days = (rows: ReturnType<typeof todo>[]) => ({
    kind: "days",
    days: [{ day: "2026-11-15", count: rows.length, rows }],
  });
  function setup() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    client.setQueryData(qk.appData("todo", [], "home"), {
      components: {
        week: {
          ok: true,
          data: { reads: {}, pages: { "2026-11-09": { page: {}, reads: { work: days([todo("w1", false)]) } } } },
        },
      },
      today: "2026-11-15",
      filters: [],
    });
    client.setQueryData(qk.blocksPage("todo", "week", "2026-11-09"), {
      page: {},
      reads: { work: days([todo("w1", false)]) },
    });
    client.setQueryData(qk.collectionRows("work"), {
      pages: [{ rows: [{ id: "w1", seq: 1, source: "form", data: { what: "w1" } }], nextCursor: null }],
      pageParams: [null],
    });
    const hook = renderHook(() => useUpdateRecord(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    type Days = { work: { days: { rows: ReturnType<typeof todo>[] }[] } };
    const batch = () =>
      client.getQueryData<{ components: { week: { data: { pages: Record<string, { reads: Days }> } } } }>(
        qk.appData("todo", [], "home"),
      )!.components.week.data.pages["2026-11-09"].reads.work.days[0].rows[0].data.done;
    const page = () =>
      client.getQueryData<{ reads: Days }>(qk.blocksPage("todo", "week", "2026-11-09"))!.reads.work.days[0].rows[0].data
        .done;
    return { client, hook, batch, page };
  }

  it("a tick on the week shows done in the cached batch and its page before the server answers", async () => {
    const { hook, batch, page } = setup();
    let answer!: (r: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (answer = r)));
    let pending!: Promise<unknown>;
    act(() => {
      pending = hook.result.current.mutateAsync({
        id: "w1",
        collectionId: "work",
        data: { done: true },
        intent: "tick",
      });
    });
    await waitFor(() => expect(batch()).toBe(true));
    expect(page()).toBe(true);
    await act(async () => {
      answer(
        new Response(JSON.stringify({ ok: true, id: "w1" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
      await pending;
    });
  });

  it("and goes back when the server refuses", async () => {
    const { hook, batch, page } = setup();
    respond(422, { ok: false, error: "Not valid", errors: [] });
    await act(async () => {
      await hook.result.current
        .mutateAsync({ id: "w1", collectionId: "work", data: { done: true } })
        .catch(() => undefined);
    });
    expect([batch(), page()]).toEqual([false, false]);
  });

  it("a move sends the list's table and leaves its own table's pages at once, coming back if refused", async () => {
    const { client, hook } = setup();
    const listed = () =>
      client.getQueryData<{ pages: { rows: unknown[] }[] }>(qk.collectionRows("work"))!.pages[0].rows.length;
    let answer!: (r: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (answer = r)));
    let pending!: Promise<unknown>;
    act(() => {
      pending = hook.result.current
        .mutateAsync({ id: "w1", collectionId: "work", data: { what: "w1" }, to: "personal" })
        .catch(() => undefined);
    });
    await waitFor(() => expect(listed()).toBe(0));
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ data: { what: "w1" }, collectionId: "personal" });
    await act(async () => {
      answer(
        new Response(JSON.stringify({ ok: false, error: "No" }), {
          status: 409,
          headers: { "content-type": "application/json" },
        }),
      );
      await pending;
    });
    expect(listed()).toBe(1);
  });
});
