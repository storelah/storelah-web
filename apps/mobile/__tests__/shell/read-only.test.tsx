import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import HomeScreen from "../../app/(tabs)/apps/index";
import NotificationsScreen from "../../app/(tabs)/notifications/index";
import { useSession, type SessionState } from "@/lib/auth/session";

// Home's reads reach the API client; the client's auth is not under test here.
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "") } }));
jest.mock("@/lib/auth/session", () => ({ useSession: jest.fn() }));
// Home and Notifications read their lists; they do not matter to the notice.
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn() }),
  useNavigation: () => ({ addListener: () => () => {} }),
  useFocusEffect: jest.fn(),
  useLocalSearchParams: () => ({}),
}));
jest.mock("@/features/capture/Dock", () => {
  const { makeMutable } = jest.requireActual<typeof import("react-native-reanimated")>("react-native-reanimated");
  const meter = { levels: makeMutable([]), shift: makeMutable(1) };
  return { useDock: () => ({ phase: "idle", queue: null, meter }) };
});
jest.mock("@/features/capture/queue", () => ({ useCaptureCards: () => [] }));
jest.mock("@/lib/api/queries/captures", () => ({
  serverNow: () => undefined,
  isNotice: () => false,
  useFeed: () => ({ data: undefined, isPending: true, isError: false, refetch: jest.fn(), dataUpdatedAt: 0 }),
}));
jest.mock("@/features/logs/watch", () => ({ useWatchCaptures: jest.fn() }));
// Home reads Expenses' template only while its Set up poster shows (round 93): never here, as the apps are still read.
jest.mock("@/lib/api/queries/templates", () => ({ useTemplates: jest.fn(), useTemplate: () => ({ data: undefined }) }));
jest.mock("@/lib/api/queries/apps", () => ({
  useApps: () => ({ data: undefined, isPending: true, isError: false, refetch: jest.fn() }),
  useAppBundle: () => ({ data: undefined, isPending: true, isError: false, refetch: jest.fn() }),
  // Home opens on the Shelf, which reads the bundles of the apps its posters add to: none while the apps are read.
  useAppBundles: () => [],
}));

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };

let client: QueryClient | null = null;
afterEach(() => {
  client?.clear();
  client = null;
});

const show = (state: SessionState, ui: ReactElement) => {
  (useSession as jest.Mock).mockReturnValue({ state, error: null, me: undefined, refetch: jest.fn() });
  render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <QueryClientProvider client={(client = new QueryClient({ defaultOptions: { queries: { retry: false } } }))}>
        {ui}
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
};

describe("Read-only notice in the tab shell", () => {
  it.each([
    ["Home", <HomeScreen key="home" />],
    ["Notifications", <NotificationsScreen key="notifications" />],
  ])("%s says changes are off for a read-only account", (_name, ui) => {
    show("readOnly", ui);
    expect(screen.getByText("Read-only")).toBeOnTheScreen();
  });

  it("stays out of the way for a normal account", () => {
    show("ready", <HomeScreen />);
    expect(screen.queryByText("Read-only")).toBeNull();
  });
});
