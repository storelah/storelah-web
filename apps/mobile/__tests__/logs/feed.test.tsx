import { HugeiconsIcon } from "@hugeicons/react-native";
import { FlashList } from "@shopify/flash-list";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { useEffect } from "react";
import { AppState, RefreshControl, type AppStateStatus } from "react-native";

import ChatsScreen from "../../app/chats/index";
import { LogsFeed } from "@/features/logs/LogsFeed";
import { useSession, type SessionState } from "@/lib/auth/session";
import { kv } from "@/lib/kv";
import { useLogsVisit } from "@/store/logs-visit";

jest.mock("@/lib/auth/session", () => ({ useSession: jest.fn() }));
const useSessionMock = useSession as jest.Mock;
const sessionAs = (state: SessionState) =>
  useSessionMock.mockReturnValue({ state, error: undefined, me: undefined, refetch: jest.fn() });
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
const mockPush = jest.fn();
let mockBlur: (() => void) | null = null;
let mockRefocus: (() => void) | null = null;
const mockUseEffect = (...args: Parameters<typeof useEffect>) => useEffect(...args);
let appStateChange: ((s: AppStateStatus) => void) | undefined;
const removeAppState = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush }),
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
  Stack: { Screen: () => null },
  Redirect: ({ href }: { href: string }) => {
    const { Text } = jest.requireActual<typeof import("react-native")>("react-native");
    return <Text>{`redirect:${href}`}</Text>;
  },
}));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;

function respond(body: unknown) {
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } }),
  );
}

const path = (i: number) => (fetchMock.mock.calls[i][0] as string).replace(/^https?:\/\/[^/]+/, "");

const NOW = "2026-10-15T06:00:00Z";
const row = (id: string, createdAt: string, extra: Record<string, unknown> = {}) => ({
  id,
  createdAt,
  updatedAt: createdAt,
  kind: "voice",
  transcript: `entry ${id}`,
  status: "needs_confirmation",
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

let client: QueryClient;
function show(ui: React.ReactElement) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  fetchMock.mockReset();
  mockPush.mockReset();
  sessionAs("ready");
  useLogsVisit.setState({ lastVisit: null });
  appStateChange = undefined;
  removeAppState.mockReset();
  jest.spyOn(AppState, "addEventListener").mockImplementation((_e, cb) => {
    appStateChange = cb as (s: AppStateStatus) => void;
    return { remove: removeAppState } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
});

afterEach(() => {
  client?.clear();
  jest.restoreAllMocks();
});

describe("Notifications feed", () => {
  it("lists the money engine's lines beside captures, each with the date of its row, and they open nothing", async () => {
    const notice = {
      type: "notice",
      id: "n1",
      kind: "row_added",
      appId: "a",
      appName: "Expenses",
      appSlug: "finance",
      appIcon: null,
      appIconColor: null,
      recordId: "r",
      what: "Salary",
      amount: 330000,
      reason: null,
      date: "2026-10-25",
      shownAt: "2026-10-25T01:00:00Z",
      text: "RM 3,300 Salary added",
    };
    respond({ rows: [{ ...row("1", "2026-10-26T05:00:00Z"), type: "capture" }, notice], nextCursor: null, now: NOW });
    show(<LogsFeed bottomInset={0} />);
    expect(await screen.findByText("RM 3,300 Salary added")).toBeTruthy();
    expect(screen.getByText("25 Oct 2026")).toBeTruthy();
    expect(await screen.findByText("“entry 1”")).toBeTruthy();
    expect(String(fetchMock.mock.calls[0][0])).toContain("/api/notifications");
    fireEvent.press(screen.getByText("RM 3,300 Salary added"));
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("asks for the next page with the server's cursor when the end is reached", async () => {
    respond({ rows: [row("1", "2026-10-15T05:00:00Z")], nextCursor: "cur 2", now: NOW });
    let release!: () => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () =>
            resolve(
              new Response(JSON.stringify({ rows: [row("2", "2026-10-14T05:00:00Z")], nextCursor: null, now: NOW }), {
                status: 200,
                headers: { "content-type": "application/json" },
              }),
            );
        }),
    );
    show(<LogsFeed bottomInset={0} />);
    await screen.findByText("“entry 1”");
    await act(async () => {
      screen.UNSAFE_getByType(FlashList).props.onEndReached();
    });
    // The next page is held unresolved until release(), so the footer must show; under a loaded parallel run it can
    // take longer than findBy's default 1 s to render.
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2), { timeout: 3000 });
    expect(await screen.findByTestId("logs-loading-more", {}, { timeout: 3000 })).toBeOnTheScreen();
    await act(async () => release());
    expect(await screen.findByText("“entry 2”", {}, { timeout: 3000 })).toBeOnTheScreen();
    expect(screen.queryByTestId("logs-loading-more")).toBeNull();
    expect(path(0)).toBe("/api/notifications");
    expect(path(1)).toBe("/api/notifications?cursor=cur%202");
  });

  it("shows a failed next page at the foot, and Try Again asks for that page again", async () => {
    respond({ rows: [row("1", "2026-10-15T05:00:00Z")], nextCursor: "cur 2", now: NOW });
    fetchMock.mockResolvedValueOnce(
      new Response("{}", { status: 500, headers: { "content-type": "application/json" } }),
    );
    show(<LogsFeed bottomInset={0} />);
    await screen.findByText("“entry 1”");
    await act(async () => {
      screen.UNSAFE_getByType(FlashList).props.onEndReached();
    });
    const footer = await screen.findByTestId("logs-more-error");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // Reaching the end again does not retry on its own (the banner resizing the list fires it); only Try Again does.
    await act(async () => {
      screen.UNSAFE_getByType(FlashList).props.onEndReached();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(within(footer).getByText("Couldn't load more")).toBeOnTheScreen();
    // The loaded logs stay, and the top banner (for a first load that failed) stays hidden.
    expect(screen.getByText("“entry 1”")).toBeOnTheScreen();
    expect(screen.queryByText("Couldn't load notifications")).toBeNull();

    respond({ rows: [row("2", "2026-10-14T05:00:00Z")], nextCursor: null, now: NOW });
    fireEvent.press(within(footer).getByRole("button", { name: /Try Again/ }));
    expect(await screen.findByText("“entry 2”")).toBeOnTheScreen();
    expect(screen.queryByTestId("logs-more-error")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(path(1)).toBe("/api/notifications?cursor=cur%202");
    expect(path(2)).toBe("/api/notifications?cursor=cur%202");
  });

  it("says a first load that failed as every Notifications failure is said, with Try Again", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Network request failed"));
    show(<LogsFeed bottomInset={0} />);
    expect(await screen.findByText("Couldn't load notifications")).toBeOnTheScreen();
    expect(screen.getByText("Check your connection, then try again.")).toBeOnTheScreen();
    respond({ rows: [row("1", "2026-10-15T05:00:00Z")], nextCursor: null, now: NOW });
    fireEvent.press(screen.getByRole("button", { name: /Try Again/ }));
    expect(await screen.findByText("“entry 1”")).toBeOnTheScreen();
    expect(screen.queryByText("Couldn't load notifications")).toBeNull();
  });

  it("names an app's Recordings in the same words when they fail to load", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Network request failed"));
    show(<LogsFeed app="app-1" bottomInset={0} />);
    expect(await screen.findByText("Couldn't load recordings")).toBeOnTheScreen();
  });

  it("names each entry for its app, or Unsaved, with one quiet status where the name does not say it all", async () => {
    respond({
      rows: [
        row("s", "2026-10-15T05:30:00Z", { status: "saved", appName: "Money", appSlug: "money", collectionId: "c" }),
        row("h", "2026-10-15T05:00:00Z"),
        row("w", "2026-10-15T04:30:00Z", { status: "processing" }),
        // Failed with an app still on its row (a table it was routed to): it never went there, so the app is not named.
        row("f", "2026-10-15T04:00:00Z", { status: "failed", appName: "Money", appSlug: "money", collectionId: "c" }),
        row("d", "2026-10-15T03:30:00Z", { status: "discarded" }),
      ],
      nextCursor: null,
      now: NOW,
    });
    show(<LogsFeed bottomInset={0} />);
    await screen.findByText("“entry s”");
    // Filed: the app's name and nothing else, no mark and no icon.
    expect(within(screen.getByTestId("log-s")).getByText("Money")).toBeOnTheScreen();
    expect(screen.queryByTestId(/^log-s-status/, { includeHiddenElements: true })).toBeNull();
    expect(within(screen.getByTestId("log-s")).UNSAFE_queryAllByType(HugeiconsIcon)).toHaveLength(0);
    // The rest: "Unsaved", one mark of its own shape, and a word.
    const says = (id: string, state: string, words: string) => {
      const r = screen.getByTestId(`log-${id}`);
      expect(within(r).getByText("Unsaved")).toBeOnTheScreen();
      expect(within(r).getByText(words)).toBeOnTheScreen();
      expect(screen.getByTestId(`log-${id}-status-${state}`, { includeHiddenElements: true })).toBeOnTheScreen();
    };
    says("h", "needs", "Choose where to save");
    says("w", "working", "Saving…");
    says("f", "failed", "Couldn't save");
    expect(within(screen.getByTestId("log-f")).queryByText("Money")).toBeNull();
    says("d", "discarded", "Discarded");
  });

  it("names the app of a held entry that only misses a detail", async () => {
    respond({
      rows: [
        row("m", "2026-10-15T05:00:00Z", {
          appName: "Money",
          appSlug: "money",
          collectionId: "c",
          decision: { unfilled: "nothing_found" },
          entries: [],
        }),
      ],
      nextCursor: null,
      now: NOW,
    });
    show(<LogsFeed bottomInset={0} />);
    await screen.findByText("“entry m”");
    expect(screen.getByLabelText(/Money, “entry m”, .*, Add details$/)).toBeOnTheScreen();
  });

  it("leaves the app's name off its own Recordings, with the time under what was said", async () => {
    respond({
      rows: [row("r", "2026-10-15T05:00:00Z", { status: "saved", appName: "Gym", appSlug: "gym", collectionId: "c" })],
      nextCursor: null,
      now: NOW,
    });
    show(<LogsFeed bottomInset={0} app="app-gym" />);
    await screen.findByText("“entry r”");
    expect(screen.queryByText("Gym")).toBeNull();
    expect(screen.getByText("1:00 pm")).toBeOnTheScreen();
    expect(screen.queryByTestId("log-r-unread")).toBeNull();
  });

  it("dots only the entries newer than the last visit, and marks the visit on blur", async () => {
    useLogsVisit.setState({ lastVisit: "2026-10-15T04:00:00Z" });
    respond({
      rows: [
        row("new", "2026-10-15T05:00:00Z"),
        row("old", "2026-10-15T03:00:00Z", { status: "saved", appName: "Gym", appSlug: "gym" }),
      ],
      nextCursor: null,
      now: NOW,
    });
    show(<LogsFeed bottomInset={0} />);
    await screen.findByText("“entry new”");
    expect(screen.getByTestId("log-new-unread")).toBeOnTheScreen();
    expect(screen.queryByTestId("log-old-unread")).toBeNull();
    // Status is in words as well as its mark.
    expect(screen.getByLabelText(/^Unread, Unsaved, “entry new”, .*, Choose where to save$/)).toBeOnTheScreen();
    expect(screen.getByLabelText(/^Gym, “entry old”, [^,]+$/)).toBeOnTheScreen();

    // The visit is recorded as soon as the screen is shown, but this visit keeps its dots.
    expect(kv.get("storelah:logsVisit")).toBe(useLogsVisit.getState().lastVisit);
    expect(useLogsVisit.getState().lastVisit! > "2026-10-15T04:00:00Z").toBe(true);
    expect(screen.getByTestId("log-new-unread")).toBeOnTheScreen();

    act(() => mockBlur?.());
    const seen = useLogsVisit.getState().lastVisit!;
    expect(seen >= "2026-10-15T05:00:00Z").toBe(true);
    expect(kv.get("storelah:logsVisit")).toBe(seen);
    expect(removeAppState).toHaveBeenCalled();
  });

  it("records the visit when the app goes to the background, which never blurs the tab", async () => {
    // An entry from the future of a phone clock running behind the server's: recorded, so it is not new next time.
    respond({ rows: [row("late", "2099-01-01T00:00:00Z")], nextCursor: null, now: NOW });
    show(<LogsFeed bottomInset={0} />);
    await screen.findByText("“entry late”");
    kv.set("storelah:logsVisit", "2000-01-01T00:00:00Z");
    respond({ rows: [row("late", "2099-01-01T00:00:00Z")], nextCursor: null, now: NOW });
    act(() => appStateChange?.("active"));
    expect(kv.get("storelah:logsVisit")).toBe("2000-01-01T00:00:00Z");
    act(() => appStateChange?.("background"));
    expect(kv.get("storelah:logsVisit")).toBe("2099-01-01T00:00:00Z");
    expect(useLogsVisit.getState().lastVisit).toBe("2099-01-01T00:00:00Z");
  });

  it("refetches on coming back to the tab or the app, so day labels follow the server's new now", async () => {
    respond({ rows: [row("a", "2026-10-15T05:00:00Z")], nextCursor: null, now: NOW });
    show(<LogsFeed bottomInset={0} />);
    await screen.findByText("Today");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    respond({ rows: [row("a", "2026-10-15T05:00:00Z")], nextCursor: null, now: "2026-10-16T06:00:00Z" });
    act(() => mockRefocus?.());
    expect(await screen.findByText("Yesterday")).toBeOnTheScreen();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(path(1)).toBe("/api/notifications");

    respond({ rows: [row("a", "2026-10-15T05:00:00Z")], nextCursor: null, now: "2026-10-15T07:00:00Z" });
    act(() => appStateChange?.("background"));
    act(() => appStateChange?.("active"));
    expect(await screen.findByText("Today")).toBeOnTheScreen();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("keeps the dots and does not refetch when iOS only goes inactive (Control Center, a call banner)", async () => {
    useLogsVisit.setState({ lastVisit: "2026-10-15T04:00:00Z" });
    respond({ rows: [row("new", "2026-10-15T05:00:00Z")], nextCursor: null, now: NOW });
    show(<LogsFeed bottomInset={0} />);
    await screen.findByText("“entry new”");
    const recorded = useLogsVisit.getState().lastVisit;
    expect(fetchMock).toHaveBeenCalledTimes(1);

    act(() => appStateChange?.("inactive"));
    act(() => appStateChange?.("active"));
    expect(screen.getByTestId("log-new-unread")).toBeOnTheScreen();
    expect(useLogsVisit.getState().lastVisit).toBe(recorded);
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("highlights the entry a link asked for", async () => {
    respond({ rows: [row("a", "2026-10-15T05:00:00Z"), row("b", "2026-10-15T04:00:00Z")], nextCursor: null, now: NOW });
    show(<LogsFeed bottomInset={0} entry="b" />);
    await screen.findByText("“entry b”");
    expect(screen.getByTestId("log-b")).toBeSelected();
    expect(screen.getByTestId("log-a")).not.toBeSelected();
    // The highlight is the ink's surface.
    expect(screen.getByTestId("log-b")).toHaveStyle({ backgroundColor: "#f6f6f7" });
    expect(screen.getByTestId("log-a")).not.toHaveStyle({ backgroundColor: "#f6f6f7" });
  });

  it("opens the entry a link asked for in its detail sheet, once per link", async () => {
    respond({ rows: [row("a", "2026-10-15T05:00:00Z"), row("b", "2026-10-15T04:00:00Z")], nextCursor: null, now: NOW });
    const view = show(<LogsFeed bottomInset={0} entry="b" />);
    await screen.findByText("“entry b”");
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith("/capture/b");
    view.rerender(
      <QueryClientProvider client={client}>
        <LogsFeed bottomInset={0} entry="b" />
      </QueryClientProvider>,
    );
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it("opens a row's detail sheet when it is tapped", async () => {
    respond({ rows: [row("a", "2026-10-15T05:00:00Z")], nextCursor: null, now: NOW });
    show(<LogsFeed bottomInset={0} />);
    await screen.findByText("“entry a”");
    fireEvent(screen.getByTestId("log-a"), "accessibilityAction", { nativeEvent: { actionName: "activate" } });
    expect(mockPush).toHaveBeenCalledWith("/capture/a");
  });

  it("shows the refresh spinner for a pull, not for a background refetch", async () => {
    respond({ rows: [row("a", "2026-10-15T05:00:00Z")], nextCursor: null, now: NOW });
    show(<LogsFeed bottomInset={0} />);
    await screen.findByText("“entry a”");
    const spinner = () => screen.UNSAFE_getByType(RefreshControl).props.refreshing as boolean;

    let release!: () => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () =>
            resolve(
              new Response(JSON.stringify({ rows: [], nextCursor: null, now: NOW }), {
                status: 200,
                headers: { "content-type": "application/json" },
              }),
            );
        }),
    );
    act(() => void client.invalidateQueries());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(spinner()).toBe(false);
    await act(async () => release());

    respond({ rows: [], nextCursor: null, now: NOW });
    act(() => screen.UNSAFE_getByType(RefreshControl).props.onRefresh());
    expect(spinner()).toBe(true);
    await waitFor(() => expect(spinner()).toBe(false));
  });
});

describe("Chats", () => {
  it("lists conversations by day and opens one on Build", async () => {
    respond({ conversations: [{ id: "c 1", title: "Gym tracker", updatedAt: new Date().toISOString() }] });
    show(<ChatsScreen />);
    expect(await screen.findByText("Gym tracker")).toBeOnTheScreen();
    expect(screen.getByText("Today")).toBeOnTheScreen();
    expect(path(0)).toBe("/api/conversations");
    fireEvent.press(screen.getByRole("link", { name: /Gym tracker/ }));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/build?c=c%201"));
  });

  it.each<SessionState>(["signedOut", "needsCode", "needsConsent"])(
    "sends a %s session back through the gate without loading chats",
    async (state) => {
      sessionAs(state);
      show(<ChatsScreen />);
      expect(screen.getByText("redirect:/")).toBeOnTheScreen();
      await act(async () => {});
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("waits in place while the session is loading, without loading chats", async () => {
    sessionAs("loading");
    show(<ChatsScreen />);
    expect(screen.getByLabelText("Loading")).toBeOnTheScreen();
    expect(screen.queryByText("redirect:/")).toBeNull();
    await act(async () => {});
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
