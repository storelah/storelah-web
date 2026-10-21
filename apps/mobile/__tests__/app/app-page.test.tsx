import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { useEffect, type ReactElement, type ReactNode } from "react";
import { Switch } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import AppScreen from "../../app/(tabs)/apps/[slug]";
import { parseView } from "@/features/app/ViewSwitcher";
import { qk } from "@/lib/api/queries/keys";
import { useSession } from "@/lib/auth/session";
import { useDockTargetStore } from "@/store/dock-target";

/**
 * The Overview draws after the bundle and the batch data query resolve; under a full parallel jest run that can take
 * longer than findBy's 1 s default, so its first card gets a little more time.
 */
const OVERVIEW_WAIT = { timeout: 4000 };

jest.mock("@/lib/auth/session", () => ({ useSession: jest.fn() }));
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

const mockSetParams = jest.fn();
const mockNavigate = jest.fn();
let mockParams: { slug: string; view?: string } = { slug: "gym" };
let mockOptions: {
  title?: string;
  headerTitle?: () => ReactNode;
  headerRight?: () => ReactNode;
  headerBackTitle?: string;
  headerTitleAlign?: string;
} = {};
let mockBlur: (() => void) | null = null;
const mockUseEffect = (...args: Parameters<typeof useEffect>) => useEffect(...args);
jest.mock("expo-router", () => ({
  useRouter: () => ({ setParams: mockSetParams, navigate: mockNavigate, push: jest.fn() }),
  useLocalSearchParams: () => mockParams,
  // Focus is an effect that runs once the screen is shown; its cleanup is the blur.
  useFocusEffect: (effect: () => void | (() => void)) => {
    mockUseEffect(() => {
      const cleanup = effect();
      mockBlur = typeof cleanup === "function" ? cleanup : null;
      return () => mockBlur?.();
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
function show() {
  // gcTime Infinity on both: a finished mutation's garbage-collection timer would otherwise keep jest running.
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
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

/** Presses the bar's palette button, as the native header draws it: its menu opens beside where it is. */
function openMenu() {
  const button = mockOptions.headerRight?.() as ReactElement<{ onOpen: (at: object) => void }>;
  act(() => button.props.onOpen({ x: 330, y: 50, width: 44, height: 44 }));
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
    // The mock's bar: "‹ Apps", the name centred, the palette button; no title row or tabs on the page.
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

  it("hands the bar the app's name as its title, always shown", async () => {
    respond(200, bundle());
    show();
    await screen.findByText("This week", {}, OVERVIEW_WAIT);
    render(<>{mockOptions.headerTitle?.()}</>);
    expect(screen.getByTestId("app-bar-title")).toHaveTextContent("Gym");
  });

  it("switches views from the palette button's menu, the overview keeping a clean URL", async () => {
    respond(200, bundle());
    show();
    await screen.findByText("This week", {}, OVERVIEW_WAIT);
    openMenu();
    // The view showing is ticked; structure is labelled "Settings", as on the web.
    expect(screen.getByTestId("app-view-overview")).toBeTruthy();
    expect(screen.getByLabelText("Settings")).toBeTruthy();
    fireEvent.press(screen.getByTestId("app-view-data"));
    expect(mockSetParams).toHaveBeenLastCalledWith({ view: "data" });
    expect(screen.queryByTestId("app-menu")).toBeNull();
    expect(parseView("structure")).toBe("structure");
    expect(parseView("nope")).toBe("overview");
    expect(parseView(["data", "data"])).toBe("overview");
  });

  it("shows the description from the menu's About", async () => {
    respond(200, bundle());
    show();
    await screen.findByText("This week", {}, OVERVIEW_WAIT);
    openMenu();
    fireEvent.press(screen.getByTestId("app-menu-about"));
    expect(screen.getByText("Sets and reps")).toBeTruthy();
    openMenu();
    fireEvent.press(screen.getByTestId("app-menu-about"));
    expect(screen.queryByText("Sets and reps")).toBeNull();
  });

  it("shows My data and Settings from the bundle", async () => {
    mockParams = { slug: "gym", view: "data" };
    respond(200, bundle());
    const { rerender } = show();
    await screen.findByText("3 entries");
    expect(screen.getByText("Bench")).toBeTruthy();
    mockParams = { slug: "gym", view: "structure" };
    rerender(<Page />);
    expect(screen.getByText("Lift")).toBeTruthy();
    expect(screen.getByText("Text")).toBeTruthy();
    expect(screen.getByTestId("structure-view")).toBeTruthy();
  });

  it("Recordings lists only this app's captures", async () => {
    mockParams = { slug: "gym", view: "recordings" };
    respond(200, bundle());
    respond(200, { rows: [], nextCursor: null, now: "2026-10-16T00:00:00Z" });
    show();
    await screen.findByText(/saves into this app/);
    expect(call(1).path).toBe("/api/captures?app=app-1");
  });

  it("makes the open app the dock's target while focused and hands it back on blur", async () => {
    respond(200, bundle());
    const { unmount } = show();
    expect(useDockTargetStore.getState().appId).toBeNull();
    await screen.findByText("This week", {}, OVERVIEW_WAIT);
    await waitFor(() => expect(useDockTargetStore.getState().appId).toBe("app-1"));
    // Another app claimed meanwhile: this page's blur leaves that claim alone.
    act(() => useDockTargetStore.getState().claim("app-2"));
    act(() => mockBlur?.());
    expect(useDockTargetStore.getState().appId).toBe("app-2");
    act(() => useDockTargetStore.getState().claim("app-1"));
    unmount();
    expect(useDockTargetStore.getState().appId).toBeNull();
  });

  it("PATCHes {color} at once from the palette, and rolls back when the save fails", async () => {
    respond(200, bundle());
    show();
    await screen.findByText("This week", {}, OVERVIEW_WAIT);
    // The palette button lives in the native header: its menu's "App Colour" opens the colour settings.
    openMenu();
    fireEvent.press(screen.getByTestId("app-menu-colour"));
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

  it("leaves the colour out of the menu for a read-only account, the views still in it", async () => {
    (useSession as jest.Mock).mockReturnValue({ state: "readOnly" });
    respond(200, bundle());
    show();
    await screen.findByText("This week", {}, OVERVIEW_WAIT);
    expect(screen.getByTestId("read-only-notice")).toBeTruthy();
    openMenu();
    expect(screen.queryByTestId("app-menu-colour")).toBeNull();
    expect(screen.getByTestId("app-view-data")).toBeTruthy();
  });

  it("says when the app is not there", async () => {
    respond(404, { error: "Not found" });
    show();
    await screen.findByTestId("app-missing");
    fireEvent.press(screen.getByText("Back to Home"));
    expect(mockNavigate).toHaveBeenCalledWith("/apps");
  });
});
