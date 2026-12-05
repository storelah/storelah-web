import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react-native";
import { useEffect, type ReactElement, type ReactNode } from "react";
import { RefreshControl, Switch } from "react-native";
import type { SharedValue } from "react-native-reanimated";
import { SafeAreaProvider } from "react-native-safe-area-context";

import AppScreen from "../../app/(tabs)/apps/[slug]";
import { parseView, SKELETON_HOLD_MS, usePageSkeleton } from "@/features/app/AppPage";
import { qk } from "@/lib/api/queries/keys";
import { useSession } from "@/lib/auth/session";
import { HomeShownContext } from "@/features/shell/home-shown";
import { useDockTargetStore } from "@/store/dock-target";
import { useHomeStore } from "@/store/home";
import { LINKS } from "@/lib/links";

/**
 * The Overview draws after the bundle and the batch data query resolve; under a full parallel jest run that can take
 * longer than findBy's 1 s default, so its first card gets a little more time.
 */
const OVERVIEW_WAIT = { timeout: 4000 };

jest.mock("@/lib/auth/session", () => ({ useSession: jest.fn() }));
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

const mockSetParams = jest.fn();
const mockNavigate = jest.fn();
let mockParams: { slug: string; view?: string; from?: string } = { slug: "gym" };
let mockOptions: {
  title?: string;
  headerTitle?: () => ReactNode;
  headerRight?: () => ReactNode;
  headerBackTitle?: string;
  headerTitleAlign?: string;
} = {};
/** Every focus effect's blur now in place: mockBlur blurs the page (each of them). */
const mockBlurs = new Set<() => void>();
const mockBlur = () => [...mockBlurs].forEach((blur) => blur());
const mockUseEffect = (...args: Parameters<typeof useEffect>) => useEffect(...args);
/** The stack's transition events, by name: mockEmit plays one to the page. */
const mockListeners = new Map<string, Set<(e: { data?: unknown }) => void>>();
const mockNavigation = {
  addListener: (name: string, fn: (e: { data?: unknown }) => void) => {
    const set = mockListeners.get(name) ?? new Set();
    set.add(fn);
    mockListeners.set(name, set);
    return () => set.delete(fn);
  },
};
const mockEmit = (name: string, data?: unknown) => mockListeners.get(name)?.forEach((fn) => fn({ data }));
jest.mock("expo-router", () => ({
  useRouter: () => ({ setParams: mockSetParams, navigate: mockNavigate, push: jest.fn() }),
  useLocalSearchParams: () => mockParams,
  useNavigation: () => mockNavigation,
  // Focus is an effect that runs once the screen is shown; its cleanup is the blur.
  useFocusEffect: (effect: () => void | (() => void)) => {
    mockUseEffect(() => {
      const cleanup = effect();
      if (typeof cleanup !== "function") return;
      mockBlurs.add(cleanup);
      return () => {
        mockBlurs.delete(cleanup);
        cleanup();
      };
    }, [effect]);
  },
  Stack: {
    Screen: ({ options }: { options: typeof mockOptions }) => {
      mockOptions = options;
      return null;
    },
  },
}));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;

function respond(status: number, body: unknown) {
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  );
}
const call = (i: number) => {
  const [url, init] = fetchMock.mock.calls[i] as [string, RequestInit];
  return { path: url.replace(/^https?:\/\/[^/]+/, ""), method: init.method ?? "GET", body: init.body };
};

const ISO = "2026-10-01T00:00:00Z";
const bundle = (over: Record<string, unknown> = {}) => ({
  app: {
    id: "app-1",
    slug: "gym",
    name: "Gym",
    description: "Sets and reps",
    color: null,
    themed: true,
    icon: null,
    iconColor: null,
    createdAt: ISO,
    ...over,
  },
  collections: [
    {
      id: "c1",
      appId: "app-1",
      key: "sets",
      label: "Sets",
      description: "",
      dateFieldKey: null,
      position: 0,
      recordCount: 3,
      createdAt: ISO,
      fields: [
        {
          id: "f1",
          key: "lift",
          label: "Lift",
          type: "text",
          options: null,
          required: true,
          description: "",
          position: 0,
        },
      ],
    },
  ],
  components: [
    {
      id: "k1",
      type: "summary_card",
      version: 1,
      title: "This week",
      config: { collection: "sets", aggregate: "count", period: "week" },
      position: 0,
    },
  ],
  theme: { name: null, chart: [], tokens: {} },
  views: ["overview", "data", "recordings", "structure"],
  today: "2026-10-16",
});

// GET /api/apps/gym/data: the Overview's batch, one summary figure.
const OVERVIEW = {
  components: { k1: { ok: true, data: { value: 12, previous: null } } },
  today: "2026-10-16",
  filters: [],
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };

let client: QueryClient;
function Page() {
  return (
    <SafeAreaProvider initialMetrics={METRICS}>
      <QueryClientProvider client={client}>
        <AppScreen />
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
/** `seed`: what the cache already holds when the page opens (Home's apps list, an app opened before). */
function show(seed?: (client: QueryClient) => void) {
  // gcTime Infinity on both: a finished mutation's garbage-collection timer would otherwise keep jest running.
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
  seed?.(client);
  return render(<Page />);
}

beforeEach(() => {
  fetchMock.mockReset();
  // Once the queued answers run out, the Overview's batch query is answered with OVERVIEW.
  fetchMock.mockImplementation(async (url: string) =>
    url.includes("/data")
      ? json(200, OVERVIEW)
      : url.endsWith("/api/collections/c1/rows")
        ? json(200, {
            rows: ["Squat", "Bench", "Row"].map((lift, i) => ({
              id: `r${i}`,
              seq: 3 - i,
              data: { lift },
              source: "form",
            })),
            nextCursor: null,
          })
        : url.endsWith("/api/collections/c1/summary")
          ? json(200, { total: 3, pending: [] })
          : json(500, { error: "unexpected" }),
  );
  mockSetParams.mockReset();
  mockNavigate.mockReset();
  mockParams = { slug: "gym" };
  mockOptions = {};
  (useSession as jest.Mock).mockReturnValue({ state: "ready" });
  useDockTargetStore.setState({ appId: null });
});
afterEach(() => client?.clear());

/** The bar's Settings button, as the native header draws it. */
function settingsButton() {
  return mockOptions.headerRight?.() as ReactElement<{ on: boolean; onPress: () => void }>;
}

describe("app page frame", () => {
  it("loads the bundle, titles the bar with the name and draws the overview under it", async () => {
    respond(200, bundle());
    show();
    expect(screen.getByTestId("app-loading")).toBeTruthy();
    await screen.findByText("This week", {}, OVERVIEW_WAIT);
    expect(call(0).path).toBe("/api/apps/gym");
    // The Overview draws from one batch query, after the bundle.
    expect(call(1).path).toBe("/api/apps/gym/data");
    expect(screen.getByText("12")).toBeTruthy();
    // The mock's bar: "‹ Apps", the name centred, the Settings button; no title row, tabs or switcher on the page.
    expect(mockOptions.title).toBe("Gym");
    expect(mockOptions.headerBackTitle).toBe("Apps");
    expect(mockOptions.headerTitleAlign).toBe("center");
    expect(screen.queryByTestId("app-title")).toBeNull();
    expect(screen.queryByTestId("app-view-overview")).toBeNull();
    expect(screen.queryByText("Sets and reps")).toBeNull();
    // No app icon (nor its old "Edit name and icon" button).
    expect(screen.queryAllByTestId(/^app-icon-/, { includeHiddenElements: true })).toHaveLength(0);
    expect(screen.queryByTestId("app-identity")).toBeNull();
  });

  it("pull to refresh reloads the app and its tables' rows, which Data reads", async () => {
    respond(200, bundle());
    show();
    await screen.findByText("This week", {}, OVERVIEW_WAIT);
    const invalidate = jest.spyOn(client, "invalidateQueries");
    const pull = screen.UNSAFE_getByType(RefreshControl);
    await act(async () => pull.props.onRefresh());
    const keys = invalidate.mock.calls.map(([filters]) => JSON.stringify(filters?.queryKey));
    expect(keys).toEqual(
      expect.arrayContaining([JSON.stringify(["apps", "gym"]), JSON.stringify(["collections", "c1", "rows"])]),
    );
  });

  it("its pull's spinner is the system's own, untinted (round 93: iOS keeps its haptic), under the band too", async () => {
    respond(200, bundle());
    show();
    await screen.findByText("This week", {}, OVERVIEW_WAIT);
    expect(screen.UNSAFE_getByType(RefreshControl).props.tintColor).toBeUndefined();
    screen.unmount();
    client.clear();
    // To-do's page: the band over a white page (round 53), where a white spinner would not show.
    mockParams = { slug: "todo" };
    respond(200, bundle({ slug: "todo", name: "To-do", templateSlug: "todo", config: { layout: { fixed: true } } }));
    show();
    await screen.findByTestId("app-bar-title", {}, OVERVIEW_WAIT);
    expect(screen.UNSAFE_getByType(RefreshControl).props.tintColor).toBeUndefined();
  });

  it("hands the bar the app's name as its title, always shown", async () => {
    respond(200, bundle());
    show();
    await screen.findByText("This week", {}, OVERVIEW_WAIT);
    render(<>{mockOptions.headerTitle?.()}</>);
    expect(screen.getByTestId("app-bar-title")).toHaveTextContent("Gym");
  });

  it("opens Settings from the bar's gear and goes back to the Overview from it, the overview keeping a clean URL", async () => {
    respond(200, bundle());
    const { rerender } = show();
    await screen.findByText("This week", {}, OVERVIEW_WAIT);
    render(<>{mockOptions.headerRight?.()}</>);
    expect(screen.getByTestId("app-settings-button").props.accessibilityLabel).toBe("Settings");
    act(() => settingsButton().props.onPress());
    expect(mockSetParams).toHaveBeenLastCalledWith({ view: "structure", table: undefined });
    mockParams = { slug: "gym", view: "structure" };
    rerender(<Page />);
    expect(settingsButton().props.on).toBe(true);
    act(() => settingsButton().props.onPress());
    expect(mockSetParams).toHaveBeenLastCalledWith({ view: undefined, table: undefined });
    expect(parseView("structure")).toBe("structure");
    expect(parseView("nope")).toBe("overview");
    expect(parseView(["data", "data"])).toBe("overview");
  });

  it("maps an old Recordings link to the Overview, and has no Recordings anywhere", async () => {
    expect(parseView("recordings")).toBe("overview");
    mockParams = { slug: "gym", view: "recordings" };
    respond(200, bundle());
    show();
    await screen.findByText("This week", {}, OVERVIEW_WAIT);
    expect(screen.queryByText("Recordings")).toBeNull();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/api/captures"))).toBe(false);
  });

  it("heads Settings with the description (About) and the colour (App Colour)", async () => {
    mockParams = { slug: "gym", view: "structure" };
    respond(200, bundle());
    show();
    await screen.findByTestId("structure-view");
    expect(screen.getByText("About")).toBeTruthy();
    expect(screen.getByText("Sets and reps")).toBeTruthy();
    expect(screen.getByText("App Colour")).toBeTruthy();
    expect(screen.getByTestId("app-appearance")).toBeTruthy();
  });

  it("switches Overview and Data with the control under the bar, which Settings leaves out", async () => {
    respond(200, bundle());
    const { rerender } = show();
    await screen.findByText("This week", {}, OVERVIEW_WAIT);
    const switcher = within(screen.getByTestId("app-view-switch"));
    expect(switcher.getByRole("tab", { name: "Overview" }).props.accessibilityState).toMatchObject({ selected: true });
    fireEvent(switcher.getByRole("tab", { name: "Data" }), "accessibilityAction", {
      nativeEvent: { actionName: "activate" },
    });
    expect(mockSetParams).toHaveBeenLastCalledWith({ view: "data", table: undefined });
    mockParams = { slug: "gym", view: "data" };
    rerender(<Page />);
    const onData = within(screen.getByTestId("app-view-switch"));
    expect(onData.getByRole("tab", { name: "Data" }).props.accessibilityState).toMatchObject({ selected: true });
    fireEvent(onData.getByRole("tab", { name: "Overview" }), "accessibilityAction", {
      nativeEvent: { actionName: "activate" },
    });
    expect(mockSetParams).toHaveBeenLastCalledWith({ view: undefined, table: undefined });
    mockParams = { slug: "gym", view: "structure" };
    rerender(<Page />);
    await screen.findByTestId("structure-view");
    expect(screen.queryByTestId("app-view-switch")).toBeNull();
  });

  it("shows Data and Settings from the bundle", async () => {
    mockParams = { slug: "gym", view: "data" };
    respond(200, bundle());
    const { rerender } = show();
    expect(await screen.findByText("Bench")).toBeTruthy();
    mockParams = { slug: "gym", view: "structure" };
    rerender(<Page />);
    expect(screen.getByText("Lift")).toBeTruthy();
    expect(screen.getByText("Text")).toBeTruthy();
    expect(screen.getByTestId("structure-view")).toBeTruthy();
  });

  it("makes the open app the dock's target while focused and hands it back on blur", async () => {
    respond(200, bundle());
    const { unmount } = show();
    expect(useDockTargetStore.getState().appId).toBeNull();
    await screen.findByText("This week", {}, OVERVIEW_WAIT);
    await waitFor(() => expect(useDockTargetStore.getState().appId).toBe("app-1"));
    // Another app claimed meanwhile: this page's blur leaves that claim alone.
    act(() => useDockTargetStore.getState().claim("app-2"));
    act(() => mockBlur());
    expect(useDockTargetStore.getState().appId).toBe("app-2");
    act(() => useDockTargetStore.getState().claim("app-1"));
    unmount();
    expect(useDockTargetStore.getState().appId).toBeNull();
  });

  it("once it has come in, Home has no share of the screen, whatever said otherwise", async () => {
    respond(200, bundle());
    client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
    });
    // A Home under the page that still says it's shown.
    const shown = { at: 1, get: () => shown.at, set: (to: number) => void (shown.at = to) };
    render(
      <HomeShownContext.Provider value={shown as unknown as SharedValue<number>}>
        <Page />
      </HomeShownContext.Provider>,
    );
    await screen.findByText("This week", {}, OVERVIEW_WAIT);
    act(() => mockEmit("transitionEnd", { closing: true }));
    expect(shown.at).toBe(1);
    act(() => mockEmit("transitionEnd", { closing: false }));
    expect(shown.at).toBe(0);
  });

  it("opened from Home, leaving it lands Home on the app's poster, however it is left", async () => {
    respond(200, bundle());
    show();
    await screen.findByText("This week", {}, OVERVIEW_WAIT);
    useHomeStore.setState({ glide: null, appsPage: false });
    act(() => mockEmit("beforeRemove", { action: { type: "GO_BACK" } }));
    expect(useHomeStore.getState().glide?.slug).toBe("gym");
    expect(useHomeStore.getState().appsPage).toBe(true);
    expect(mockNavigate).not.toHaveBeenCalledWith(LINKS.notifications);
  });

  it("opened from Notifications, its back and the back swipe go back to Notifications, never to Home's poster", async () => {
    mockParams = { slug: "gym", from: "notifications" };
    respond(200, bundle());
    show();
    await screen.findByText("This week", {}, OVERVIEW_WAIT);
    useHomeStore.setState({ glide: null });
    // The page's own back button (router.back), then the bar's or the swipe's (native-stack's POP).
    for (const type of ["GO_BACK", "POP"]) {
      mockNavigate.mockClear();
      act(() => mockEmit("beforeRemove", { action: { type } }));
      expect(mockNavigate).toHaveBeenCalledWith(LINKS.notifications);
    }
    expect(useHomeStore.getState().glide).toBeNull();
    // The Apps tab (its stack popped to Home) still goes Home, with no step to Notifications.
    mockNavigate.mockClear();
    act(() => mockEmit("beforeRemove", { action: { type: "POP_TO_TOP" } }));
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(useHomeStore.getState().glide).toBeNull();
  });

  it("a template's band names its back for where it goes: Notifications when opened from there, else Home", async () => {
    const todo = bundle({ slug: "todo", name: "To-do", templateSlug: "todo", config: { layout: { fixed: true } } });
    mockParams = { slug: "todo", from: "notifications" };
    respond(200, todo);
    show();
    expect(await screen.findByTestId("app-back", {}, OVERVIEW_WAIT)).toHaveProp(
      "accessibilityLabel",
      "Back to Notifications",
    );
    screen.unmount();
    client.clear();
    mockParams = { slug: "todo" };
    respond(200, todo);
    show();
    expect(await screen.findByTestId("app-back", {}, OVERVIEW_WAIT)).toHaveProp("accessibilityLabel", "Back to Home");
  });

  it("PATCHes {color} at once from the palette, and rolls back when the save fails", async () => {
    mockParams = { slug: "gym", view: "structure" };
    respond(200, bundle());
    show();
    // App Colour heads the Settings view.
    await screen.findByTestId("app-appearance");
    expect(screen.UNSAFE_getByType(Switch).props.disabled).toBe(true);

    // The server, by route: PATCH answers `patch`, the bundle refetch answers with what was saved.
    let saved: Record<string, unknown> = {};
    let patch = 200;
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (init.method === "PATCH") {
        if (patch !== 200) return json(patch, { error: "boom" });
        saved = { ...saved, ...(JSON.parse(String(init.body)) as Record<string, unknown>) };
        return json(200, { ok: true });
      }
      if (url.includes("/api/apps/gym/data")) return json(200, OVERVIEW);
      if (url.includes("/api/collections/")) return json(200, { rows: [], nextCursor: null, total: 0, pending: [] });
      return url.endsWith("/api/apps/gym") ? json(200, bundle(saved)) : json(200, { apps: [] });
    });
    const patches = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit).method === "PATCH");

    fireEvent.press(screen.getByTestId("app-colour-blue"));
    // Applied to the cached bundle before the save answers.
    await waitFor(() => expect(client.getQueryData<{ app: { color: string } }>(qk.app("gym"))?.app.color).toBe("blue"));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0][1].body).toBe(JSON.stringify({ color: "blue" }));
    expect(call(2).path).toBe("/api/apps/gym");
    await waitFor(() =>
      expect(screen.getByTestId("app-colour-blue").props.accessibilityState).toMatchObject({ checked: true }),
    );
    await waitFor(() => expect(screen.UNSAFE_getByType(Switch).props.disabled).toBe(false));

    patch = 500;
    fireEvent.press(screen.getByTestId("app-colour-red"));
    await screen.findByText(/Could not save that/);
    expect(patches()[1][1].body).toBe(JSON.stringify({ color: "red" }));
    await waitFor(() => expect(client.getQueryData<{ app: { color: string } }>(qk.app("gym"))?.app.color).toBe("blue"));
    expect(screen.getByTestId("app-colour-blue").props.accessibilityState).toMatchObject({ checked: true });
  });

  it("leaves the colour out of Settings for a read-only account, every view still open to it", async () => {
    (useSession as jest.Mock).mockReturnValue({ state: "readOnly" });
    respond(200, bundle());
    const { rerender } = show();
    await screen.findByText("This week", {}, OVERVIEW_WAIT);
    expect(screen.getByTestId("read-only-notice")).toBeTruthy();
    expect(settingsButton()).toBeTruthy();
    mockParams = { slug: "gym", view: "structure" };
    rerender(<Page />);
    await screen.findByTestId("structure-view");
    expect(screen.getByText("Sets and reps")).toBeTruthy();
    expect(screen.queryByTestId("app-appearance")).toBeNull();
    expect(screen.queryByText("App Colour")).toBeNull();
    mockParams = { slug: "gym", view: "data" };
    rerender(<Page />);
    await screen.findByText("Bench");
  });

  describe("its skeleton (round 93, board v120 pgSk)", () => {
    // A To-do: a template (the band, the big switch) with lists, so its Overview's shape is To-do's.
    const todoApp = {
      slug: "todo",
      name: "To-do",
      templateSlug: "todo",
      config: { layout: { fixed: true, lists: ["sets"] } },
    };
    const todo = bundle(todoApp);
    /** Home's apps list, which named the app before its page opened. */
    const listed = (c: QueryClient) => c.setQueryData(qk.apps, { apps: [todo.app] });
    const wait = (ms: number) => act(() => new Promise<void>((done) => setTimeout(done, ms)));
    beforeEach(() => {
      mockParams = { slug: "todo" };
    });

    it("opens on the page's own shape in bars, one busy Loading, under its real band and switch", async () => {
      respond(200, todo);
      show(listed);
      const bars = screen.getByTestId("app-skeleton");
      expect(bars).toHaveProp("accessibilityLabel", "Loading");
      expect(bars).toHaveProp("accessibilityState", { busy: true });
      expect(screen.queryByTestId("app-loading")).toBeNull();
      // Real at once, from the list: the band's name and the Overview | Data switch.
      expect(screen.getByTestId("app-bar-title")).toHaveTextContent("To-do");
      expect(screen.getByTestId("app-view-switch")).toBeTruthy();
      // The content takes the bars' place once its cards are here.
      await screen.findByText("This week", {}, OVERVIEW_WAIT);
      expect(screen.queryByTestId("app-skeleton")).toBeNull();
    });

    it("stays while the page slides in, past its data and its 300 ms", async () => {
      respond(200, todo);
      show(listed);
      act(() => mockEmit("transitionStart", { closing: false }));
      await waitFor(() => expect(client.getQueryData(qk.appData("todo", []))).toBeDefined(), OVERVIEW_WAIT);
      await wait(SKELETON_HOLD_MS + 50);
      expect(screen.getByTestId("app-skeleton")).toBeTruthy();
      act(() => mockEmit("transitionEnd", { closing: false }));
      await screen.findByText("This week", {}, OVERVIEW_WAIT);
      expect(screen.queryByTestId("app-skeleton")).toBeNull();
    });

    it("never shows for a page whose data is cached: the content at once", () => {
      respond(200, todo);
      show((c) => {
        listed(c);
        c.setQueryData(qk.app("todo"), todo);
        c.setQueryData(qk.appData("todo", []), OVERVIEW);
      });
      expect(screen.getByText("This week")).toBeTruthy();
      expect(screen.queryByTestId("app-skeleton")).toBeNull();
    });

    it("gives way to the banner when the app is not there: no bars, no switch", async () => {
      respond(404, { error: "not found" });
      show(listed);
      await screen.findByTestId("app-missing", {}, OVERVIEW_WAIT);
      expect(screen.queryByTestId("app-skeleton")).toBeNull();
      expect(screen.queryByTestId("app-view-switch")).toBeNull();
    });

    it("has no shape for an app that is not a template's: the loading placeholder, as before", () => {
      respond(200, bundle());
      mockParams = { slug: "gym" };
      show();
      expect(screen.getByTestId("app-loading")).toBeTruthy();
      expect(screen.queryByTestId("app-skeleton")).toBeNull();
    });

    describe("usePageSkeleton", () => {
      beforeEach(() => jest.useFakeTimers());
      afterEach(() => jest.useRealTimers());
      const hook = (ready: boolean, moving: boolean) =>
        renderHook((p: { ready: boolean; moving: boolean }) => usePageSkeleton(p.ready, p.moving), {
          initialProps: { ready, moving },
        });

      it("holds the bars 300 ms past their first frame, then fades the content in once", () => {
        const { result, rerender } = hook(false, false);
        expect(result.current).toEqual({ on: true, fading: false });
        act(() => jest.advanceTimersByTime(100));
        rerender({ ready: true, moving: false });
        act(() => jest.advanceTimersByTime(SKELETON_HOLD_MS - 110));
        expect(result.current.on).toBe(true);
        act(() => jest.advanceTimersByTime(20));
        expect(result.current).toEqual({ on: false, fading: true });
        act(() => jest.advanceTimersByTime(300));
        expect(result.current).toEqual({ on: false, fading: false });
      });

      it("waits for the push to end, however long the data has been here", () => {
        const { result, rerender } = hook(false, true);
        rerender({ ready: true, moving: true });
        act(() => jest.advanceTimersByTime(2000));
        expect(result.current.on).toBe(true);
        rerender({ ready: true, moving: false });
        act(() => jest.advanceTimersByTime(0));
        expect(result.current).toEqual({ on: false, fading: true });
      });

      it("a page ready on its first frame never shows it, nor fades", () => {
        const { result, rerender } = hook(true, true);
        expect(result.current).toEqual({ on: false, fading: false });
        rerender({ ready: true, moving: false });
        expect(result.current).toEqual({ on: false, fading: false });
      });
    });
  });

  it("says when the app is not there", async () => {
    respond(404, { error: "Not found" });
    show();
    await screen.findByTestId("app-missing");
    fireEvent.press(screen.getByText("Back to Home"));
    expect(mockNavigate).toHaveBeenCalledWith("/apps");
  });
});
