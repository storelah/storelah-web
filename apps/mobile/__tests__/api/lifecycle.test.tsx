// Focus and reconnect on a phone (lib/api/lifecycle.ts): coming back from the background refetches mounted, stale
// queries (the apps grid, an app page's Overview data with the server's `today`); returning from "inactive" (Control
// Center, a call banner) does not; a connection coming back refetches a query that failed offline. AppState and
// expo-network are faked; the client runs with the app's LIFECYCLE_QUERY_DEFAULTS.
import { focusManager, onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import * as Network from "expo-network";
import type { ReactNode } from "react";
import { AppState, type AppStateStatus } from "react-native";

import { isOnline, LIFECYCLE_QUERY_DEFAULTS, listenForAppLifecycle } from "@/lib/api/lifecycle";
import { useApps } from "@/lib/api/queries/apps";
import { useOverviewData } from "@/lib/api/queries/data";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
// Plain functions, not jest.fn: restoreAllMocks would strip a jest.fn's implementation after the first test.
let mockNetworkChange: ((s: Network.NetworkState) => void) | null = null;
let mockNetworkAtLaunch: Network.NetworkState = { isConnected: true, isInternetReachable: true };
jest.mock("expo-network", () => ({
  addNetworkStateListener: (cb: (s: Network.NetworkState) => void) => {
    mockNetworkChange = cb;
    return { remove: () => (mockNetworkChange = null) };
  },
  getNetworkStateAsync: async () => mockNetworkAtLaunch,
}));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const paths = () => fetchMock.mock.calls.map(([url]) => (url as string).replace(/^https?:\/\/[^/]+/, ""));
const count = (path: string) => paths().filter((p) => p === path).length;

/** Lets the network fake's first read and any refetch it started settle. */
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

let appStateChange: ((s: AppStateStatus) => void) | null = null;
const goTo = (...states: AppStateStatus[]) =>
  act(() => {
    for (const s of states) {
      (AppState as { currentState: string }).currentState = s;
      appStateChange?.(s);
    }
  });

let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  fetchMock.mockReset();
  mockNetworkAtLaunch = { isConnected: true, isInternetReachable: true };
  Object.defineProperty(AppState, "currentState", { value: "active", configurable: true, writable: true });
  jest.spyOn(AppState, "addEventListener").mockImplementation(((_e: string, cb: (s: AppStateStatus) => void) => {
    appStateChange = cb;
    return { remove: () => (appStateChange = null) };
  }) as unknown as typeof AppState.addEventListener);
  listenForAppLifecycle();
  client = new QueryClient({
    defaultOptions: { queries: { ...LIFECYCLE_QUERY_DEFAULTS, retry: false, gcTime: Infinity } },
  });
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
});

/** The apps grid and an app page's Overview, both mounted and loaded once. */
async function mountScreens() {
  fetchMock.mockImplementation(async (url: string) =>
    url.endsWith("/api/apps") ? json({ apps: [] }) : json({ components: {}, today: "2026-10-16", filters: [] }),
  );
  const apps = renderHook(() => useApps(), { wrapper });
  const data = renderHook(() => useOverviewData("gym"), { wrapper });
  // A screen reads `data`, and only what a render reads makes the hook render again (tracked props): so do these.
  await waitFor(() =>
    expect([apps.result.current.data, data.result.current.data?.today]).toEqual([{ apps: [] }, "2026-10-16"]),
  );
  await settle();
  expect([count("/api/apps"), count("/api/apps/gym/data")]).toEqual([1, 1]);
  return { apps, data };
}

describe("focus: coming back to the app", () => {
  it("from the background refetches the apps grid and the app's data (the server's new `today`)", async () => {
    const { data } = await mountScreens();
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith("/api/apps") ? json({ apps: [] }) : json({ components: {}, today: "2026-10-17", filters: [] }),
    );
    await goTo("inactive", "background");
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await goTo("active");
    await waitFor(() => expect([count("/api/apps"), count("/api/apps/gym/data")]).toEqual([2, 2]));
    await waitFor(() => expect(data.result.current.data?.today).toBe("2026-10-17"));
  });

  it("through inactive on the way back still counts (background, inactive, active)", async () => {
    await mountScreens();
    await goTo("background", "inactive", "active");
    await waitFor(() => expect([count("/api/apps"), count("/api/apps/gym/data")]).toEqual([2, 2]));
  });

  it("from inactive alone (Control Center, a call banner) refetches nothing", async () => {
    await mountScreens();
    await goTo("inactive", "active", "inactive", "active");
    await settle();
    expect([count("/api/apps"), count("/api/apps/gym/data")]).toEqual([1, 1]);
  });
});

describe("reconnect", () => {
  it("refetches a query that failed offline", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Network request failed"));
    const apps = renderHook(() => useApps(), { wrapper });
    await waitFor(() => expect([apps.result.current.isError, apps.result.current.data]).toEqual([true, undefined]));
    await settle();

    fetchMock.mockResolvedValue(json({ apps: [] }));
    act(() => mockNetworkChange?.({ isConnected: false, isInternetReachable: false }));
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    act(() => mockNetworkChange?.({ isConnected: true, isInternetReachable: true }));
    await waitFor(() => expect(apps.result.current.data).toEqual({ apps: [] }));
    expect(count("/api/apps")).toBe(2);
  });

  it("a launch without a connection is read once, so the connection arriving counts as coming back", async () => {
    mockNetworkAtLaunch = { isConnected: false };
    listenForAppLifecycle();
    await settle();
    expect(onlineManager.isOnline()).toBe(false);
    act(() => mockNetworkChange?.({ isConnected: true, isInternetReachable: null as unknown as boolean }));
    expect(onlineManager.isOnline()).toBe(true);
  });

  it("online means connected and not known to be unreachable", () => {
    expect(isOnline({ isConnected: true, isInternetReachable: true })).toBe(true);
    expect(isOnline({ isConnected: true })).toBe(true);
    expect(isOnline({ isConnected: true, isInternetReachable: false })).toBe(false);
    expect(isOnline({ isConnected: false })).toBe(false);
    expect(isOnline({})).toBe(false);
  });
});
