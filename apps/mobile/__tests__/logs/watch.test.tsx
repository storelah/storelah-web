// Notifications rows still being worked on elsewhere (the web, another device, a capture this phone's queue does not
// follow) flip to their outcome while the screen is open, without a pull (web useWatchCaptures).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react-native";
import { useEffect } from "react";
import { AppState, type AppStateStatus } from "react-native";

import { createCaptureQueue, MAX_STREAMS, type CaptureQueue } from "@storelah/shared/capture/queue-core";

import { LogsFeed } from "@/features/logs/LogsFeed";
import { PROCESSING_CHECK_MS } from "@/features/logs/watch";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

let mockBlur: (() => void) | null = null;
let mockRefocus: (() => void) | null = null;
const mockUseEffect = (...args: Parameters<typeof useEffect>) => useEffect(...args);
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn() }),
  // Focus is an effect that runs once the screen is shown; its cleanup is the blur.
  useFocusEffect: (effect: () => void | (() => void)) => {
    mockUseEffect(() => {
      const focus = () => {
        const cleanup = effect();
        mockBlur = typeof cleanup === "function" ? cleanup : null;
      };
      focus();
      mockRefocus = () => {
        mockBlur?.();
        focus();
      };
      return () => mockBlur?.();
    }, [effect]);
  },
}));

/** The fake event stream: one per open, with what it was told and whether it was closed. */
type Stream = { id: string; message: (data: string) => void; error: (closed: boolean) => void; closed: boolean };
const streams: Stream[] = [];
const never = () => new Promise<void>(() => {});

/** A real shared queue on the fake stream: the list's streams take its slots, shared with the dock's. */
function makeQueue(): CaptureQueue {
  return createCaptureQueue({
    store: { all: async () => [], put: async () => {}, update: async () => null, delete: async () => {} },
    transport: { upload: async () => ({ status: 0, json: null }), get: async () => ({ status: 0, view: null }) },
    follow: {
      open: (id, on) => {
        const s = { id, ...on, closed: false };
        streams.push(s);
        return () => void (s.closed = true);
      },
    },
    emit: () => {},
    clock: {
      now: () => Date.now(),
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      online: never,
      visible: never,
    },
    randomBytes: (n) => new Uint8Array(n),
  });
}

let mockQueue: CaptureQueue;
const mockFollowed = new Set<string>();
jest.mock("@/features/capture/queue", () => ({
  isFollowing: (id: string) => mockFollowed.has(id),
  openCaptureStream: (...args: Parameters<CaptureQueue["openCaptureStream"]>) => mockQueue.openCaptureStream(...args),
}));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const paths = () => fetchMock.mock.calls.map((c) => (c[0] as string).replace(/^https?:\/\/[^/]+/, ""));

const NOW = "2026-10-15T06:00:00Z";
const row = (id: string, status: string, extra: Record<string, unknown> = {}) => ({
  id,
  createdAt: "2026-10-15T05:00:00Z",
  updatedAt: "2026-10-15T05:00:00Z",
  kind: "voice",
  transcript: "",
  status,
  stage: null,
  collectionId: null,
  recordIds: [],
  error: null,
  appId: null,
  appName: null,
  appSlug: null,
  appIcon: null,
  appIconColor: null,
  collectionLabel: null,
  ...extra,
});
const view = (id: string, status: string, transcript = "") => ({ capture: { ...row(id, status), transcript } });

/** Answers the list with `list()` and each capture with `one(id)`, as many times as they are asked. */
function serve(list: () => unknown, one: (id: string) => Response = () => json({}, 500)) {
  fetchMock.mockImplementation(async (url: string) => {
    const m = /\/api\/captures\/([^/?]+)$/.exec(url);
    return m ? one(decodeURIComponent(m[1])) : json(list());
  });
}

let client: QueryClient;
let appStateChange: ((s: AppStateStatus) => void) | undefined;
function show() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <QueryClientProvider client={client}>
      <LogsFeed bottomInset={0} />
    </QueryClientProvider>,
  );
}
const entryRow = (id: string) => screen.getByTestId(`log-${id}`);

beforeEach(() => {
  jest.useFakeTimers();
  fetchMock.mockReset();
  streams.length = 0;
  mockFollowed.clear();
  mockQueue = makeQueue();
  const listeners = new Set<(s: AppStateStatus) => void>();
  appStateChange = (s) => [...listeners].forEach((cb) => cb(s));
  jest.spyOn(AppState, "addEventListener").mockImplementation((_e, cb) => {
    const listener = cb as (s: AppStateStatus) => void;
    listeners.add(listener);
    return { remove: () => void listeners.delete(listener) } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
});

afterEach(() => {
  client?.clear();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("watching processing rows", () => {
  it("flips a row from another source to its outcome over its event stream, without a pull", async () => {
    let status = "processing";
    serve(() => ({
      rows: [row("w", status, status === "processing" ? {} : { transcript: "two eggs" })],
      nextCursor: null,
      now: NOW,
    }));
    show();
    expect(await screen.findByText("Working out what you said…")).toBeOnTheScreen();
    expect(entryRow("w")).toHaveAccessibleName(/Saving…/);
    expect(streams.map((s) => s.id)).toEqual(["w"]);
    const listAsks = () => paths().filter((p) => p === "/api/notifications").length;
    expect(listAsks()).toBe(1);

    // The first state only sets what is known; a status that stays processing changes nothing.
    act(() => streams[0].message(JSON.stringify(view("w", "processing"))));
    await act(async () => {});
    expect(listAsks()).toBe(1);

    status = "saved";
    act(() => streams[0].message(JSON.stringify(view("w", "saved", "two eggs"))));
    expect(await screen.findByText("“two eggs”")).toBeOnTheScreen();
    expect(entryRow("w")).toHaveAccessibleName(/Saved/);
    expect(listAsks()).toBe(2);
    expect(streams[0].closed).toBe(true);
  });

  it("refetches when what was heard arrives, before the outcome", async () => {
    let transcript = "";
    serve(() => ({ rows: [row("w", "processing", { transcript })], nextCursor: null, now: NOW }));
    show();
    await screen.findByText("Working out what you said…");
    act(() => streams[0].message(JSON.stringify(view("w", "processing"))));
    transcript = "a coffee";
    act(() => streams[0].message(JSON.stringify(view("w", "processing", "a coffee"))));
    expect(await screen.findByText("“a coffee”")).toBeOnTheScreen();
    expect(streams[0].closed).toBe(false);
  });

  it(`follows at most ${MAX_STREAMS} rows over a stream and polls the rest every few seconds`, async () => {
    const done = new Set<string>();
    const rows = () => ({
      rows: ["a", "b", "x", "c"].map((id) => row(id, done.has(id) ? "failed" : "processing")),
      nextCursor: null,
      now: NOW,
    });
    serve(rows, (id) => {
      done.add(id);
      return json(view(id, "failed"));
    });
    show();
    await screen.findAllByText("Working out what you said…");
    expect(streams.map((s) => s.id)).toEqual(["a", "b", "x"]);
    // Each stream says where it is on connect, so neither falls back to polling.
    act(() => streams.forEach((s) => s.message(JSON.stringify(view(s.id, "processing")))));
    expect(paths()).toEqual(["/api/notifications"]);

    await act(async () => void jest.advanceTimersByTime(PROCESSING_CHECK_MS));
    expect(paths()).toContain("/api/captures/c");
    expect(
      paths()
        .filter((p) => p.startsWith("/api/captures/"))
        .every((p) => p === "/api/captures/c"),
    ).toBe(true);
    await waitFor(() => expect(entryRow("c")).toHaveAccessibleName(/Couldn't save/));
    expect(paths().filter((p) => p === "/api/notifications")).toHaveLength(2);
    expect(entryRow("a")).toHaveAccessibleName(/Saving…/);
  });

  it("shares the queue's stream slots with the dock's captures", async () => {
    const dock = mockQueue.openCaptureStream("dock", { message: () => {}, giveUp: () => {} });
    expect(dock).not.toBeNull();
    serve(
      () => ({ rows: ["a", "b", "c"].map((id) => row(id, "processing")), nextCursor: null, now: NOW }),
      (id) => json(view(id, "processing")),
    );
    show();
    await screen.findAllByText("Working out what you said…");
    // The dock holds one of the queue's slots, so the list follows one row fewer and polls the rest.
    expect(streams.map((s) => s.id)).toEqual(["dock", "a", "b"]);
    act(() => streams.forEach((s) => s.message(JSON.stringify(view(s.id, "processing")))));
    await act(async () => void jest.advanceTimersByTime(PROCESSING_CHECK_MS));
    expect(paths().filter((p) => p.startsWith("/api/captures/"))).toEqual(["/api/captures/c"]);
  });

  it("polls a row whose stream drops or stays silent", async () => {
    serve(
      () => ({ rows: [row("s", "processing")], nextCursor: null, now: NOW }),
      (id) => json(view(id, "processing")),
    );
    show();
    await screen.findByText("Working out what you said…");
    expect(streams).toHaveLength(1);
    await act(async () => void jest.advanceTimersByTime(3_000));
    expect(streams[0].closed).toBe(true);
    await act(async () => void jest.advanceTimersByTime(PROCESSING_CHECK_MS));
    expect(paths()).toContain("/api/captures/s");
  });

  it("opens no second follower for a row this phone's queue follows", async () => {
    mockFollowed.add("q");
    serve(
      () => ({ rows: [row("q", "processing")], nextCursor: null, now: NOW }),
      (id) => json(view(id, "saved")),
    );
    show();
    await screen.findByText("Working out what you said…");
    await act(async () => void jest.advanceTimersByTime(PROCESSING_CHECK_MS * 4));
    expect(streams).toHaveLength(0);
    expect(paths()).toEqual(["/api/notifications"]);
  });

  it("stops watching on blur and while the app is away, and starts again on return", async () => {
    serve(
      () => ({
        rows: ["w", "p1", "p2", "p3"].map((id) => row(id, "processing")),
        nextCursor: null,
        now: NOW,
      }),
      (id) => json(view(id, "processing")),
    );
    show();
    await screen.findAllByText("Working out what you said…");
    expect(streams).toHaveLength(MAX_STREAMS);
    act(() => streams.forEach((s) => s.message(JSON.stringify(view(s.id, "processing")))));

    act(() => mockBlur?.());
    expect(streams.every((s) => s.closed)).toBe(true);
    fetchMock.mockClear();
    await act(async () => void jest.advanceTimersByTime(PROCESSING_CHECK_MS * 4));
    expect(fetchMock).not.toHaveBeenCalled();

    act(() => mockRefocus?.());
    // Blur gave every slot back to the queue.
    expect(streams).toHaveLength(2 * MAX_STREAMS);
    act(() => streams.slice(MAX_STREAMS).forEach((s) => s.message(JSON.stringify(view(s.id, "processing")))));

    // iOS "inactive" (Control Center, Face ID, a banner) is not leaving the app: every stream stays open.
    act(() => appStateChange?.("inactive"));
    expect(streams.slice(MAX_STREAMS).every((s) => !s.closed)).toBe(true);
    act(() => appStateChange?.("active"));
    expect(streams).toHaveLength(2 * MAX_STREAMS);

    act(() => appStateChange?.("background"));
    expect(streams.every((s) => s.closed)).toBe(true);
    fetchMock.mockClear();
    await act(async () => void jest.advanceTimersByTime(PROCESSING_CHECK_MS * 4));
    expect(paths().filter((p) => p.startsWith("/api/captures/"))).toEqual([]);

    act(() => appStateChange?.("active"));
    expect(streams).toHaveLength(3 * MAX_STREAMS);
    expect(streams.slice(2 * MAX_STREAMS).every((s) => !s.closed)).toBe(true);
  });
});
