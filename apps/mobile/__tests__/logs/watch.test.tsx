// Logs rows still being worked on elsewhere (the web, another device, a capture this phone's queue does not follow)
// flip to their outcome while the screen is open, without a pull (web useWatchCaptures).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react-native";
import { useEffect } from "react";
import { AppState, type AppStateStatus } from "react-native";

import { LogsFeed } from "@/features/logs/LogsFeed";
import { MAX_WATCH_STREAMS, PROCESSING_CHECK_MS } from "@/features/logs/watch";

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
const mockStreams: Stream[] = [];
jest.mock("@/features/capture/follow", () => ({
  followCapture: {
    open: (id: string, on: { message: (data: string) => void; error: (closed: boolean) => void }) => {
      const s = { id, ...on, closed: false };
      mockStreams.push(s);
      return () => void (s.closed = true);
    },
  },
}));

const mockFollowed = new Set<string>();
jest.mock("@/features/capture/queue", () => ({ isFollowing: (id: string) => mockFollowed.has(id) }));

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
const tile = (id: string) => screen.getByTestId(`log-${id}`);

beforeEach(() => {
  jest.useFakeTimers();
  fetchMock.mockReset();
  mockStreams.length = 0;
  mockFollowed.clear();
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
    expect(await screen.findByText("Listening back…")).toBeOnTheScreen();
    expect(tile("w")).toHaveAccessibleName(/Working on it/);
    expect(mockStreams.map((s) => s.id)).toEqual(["w"]);
    const listAsks = () => paths().filter((p) => p === "/api/captures").length;
    expect(listAsks()).toBe(1);

    // The first state only sets what is known; a status that stays processing changes nothing.
    act(() => mockStreams[0].message(JSON.stringify(view("w", "processing"))));
    await act(async () => {});
    expect(listAsks()).toBe(1);

    status = "saved";
    act(() => mockStreams[0].message(JSON.stringify(view("w", "saved", "two eggs"))));
    expect(await screen.findByText("“two eggs”")).toBeOnTheScreen();
    expect(tile("w")).toHaveAccessibleName(/Saved/);
    expect(listAsks()).toBe(2);
    expect(mockStreams[0].closed).toBe(true);
  });

  it("refetches when what was heard arrives, before the outcome", async () => {
    let transcript = "";
    serve(() => ({ rows: [row("w", "processing", { transcript })], nextCursor: null, now: NOW }));
    show();
    await screen.findByText("Listening back…");
    act(() => mockStreams[0].message(JSON.stringify(view("w", "processing"))));
    transcript = "a coffee";
    act(() => mockStreams[0].message(JSON.stringify(view("w", "processing", "a coffee"))));
    expect(await screen.findByText("“a coffee”")).toBeOnTheScreen();
    expect(mockStreams[0].closed).toBe(false);
  });

  it(`follows at most ${MAX_WATCH_STREAMS} rows over a stream and polls the rest every few seconds`, async () => {
    const done = new Set<string>();
    const rows = () => ({
      rows: ["a", "b", "c"].map((id) => row(id, done.has(id) ? "failed" : "processing")),
      nextCursor: null,
      now: NOW,
    });
    serve(rows, (id) => {
      done.add(id);
      return json(view(id, "failed"));
    });
    show();
    await screen.findAllByText("Listening back…");
    expect(mockStreams.map((s) => s.id)).toEqual(["a", "b"]);
    // Each stream says where it is on connect, so neither falls back to polling.
    act(() => mockStreams.forEach((s) => s.message(JSON.stringify(view(s.id, "processing")))));
    expect(paths()).toEqual(["/api/captures"]);

    await act(async () => void jest.advanceTimersByTime(PROCESSING_CHECK_MS));
    expect(paths()).toContain("/api/captures/c");
    expect(
      paths()
        .filter((p) => p.startsWith("/api/captures/"))
        .every((p) => p === "/api/captures/c"),
    ).toBe(true);
    await waitFor(() => expect(tile("c")).toHaveAccessibleName(/Not saved/));
    expect(paths().filter((p) => p === "/api/captures")).toHaveLength(2);
    expect(tile("a")).toHaveAccessibleName(/Working on it/);
  });

  it("polls a row whose stream drops or stays silent", async () => {
    serve(
      () => ({ rows: [row("s", "processing")], nextCursor: null, now: NOW }),
      (id) => json(view(id, "processing")),
    );
    show();
    await screen.findByText("Listening back…");
    expect(mockStreams).toHaveLength(1);
    await act(async () => void jest.advanceTimersByTime(3_000));
    expect(mockStreams[0].closed).toBe(true);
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
    await screen.findByText("Listening back…");
    await act(async () => void jest.advanceTimersByTime(PROCESSING_CHECK_MS * 4));
    expect(mockStreams).toHaveLength(0);
    expect(paths()).toEqual(["/api/captures"]);
  });

  it("stops watching on blur and while the app is away, and starts again on return", async () => {
    serve(
      () => ({
        rows: [row("w", "processing"), row("p1", "processing"), row("p2", "processing")],
        nextCursor: null,
        now: NOW,
      }),
      (id) => json(view(id, "processing")),
    );
    show();
    await screen.findAllByText("Listening back…");
    expect(mockStreams).toHaveLength(2);
    act(() => mockStreams.forEach((s) => s.message(JSON.stringify(view(s.id, "processing")))));

    act(() => mockBlur?.());
    expect(mockStreams.every((s) => s.closed)).toBe(true);
    fetchMock.mockClear();
    await act(async () => void jest.advanceTimersByTime(PROCESSING_CHECK_MS * 4));
    expect(fetchMock).not.toHaveBeenCalled();

    act(() => mockRefocus?.());
    expect(mockStreams).toHaveLength(4);
    act(() => mockStreams.slice(2).forEach((s) => s.message(JSON.stringify(view(s.id, "processing")))));

    act(() => appStateChange?.("background"));
    expect(mockStreams.every((s) => s.closed)).toBe(true);
    fetchMock.mockClear();
    await act(async () => void jest.advanceTimersByTime(PROCESSING_CHECK_MS * 4));
    expect(paths().filter((p) => p.startsWith("/api/captures/"))).toEqual([]);

    act(() => appStateChange?.("active"));
    expect(mockStreams).toHaveLength(6);
    expect(mockStreams.slice(4).every((s) => !s.closed)).toBe(true);
  });
});
