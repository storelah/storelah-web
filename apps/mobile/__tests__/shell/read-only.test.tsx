import { render, screen } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import AppsScreen from "../../app/(tabs)/apps/all_apps";
import NotificationsScreen from "../../app/(tabs)/notifications/index";
import { useSession, type SessionState } from "@/lib/auth/session";

// Edit mode (useEditMode) reaches the API client; the client's auth is not under test here.
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "") } }));
jest.mock("@/lib/auth/session", () => ({ useSession: jest.fn() }));
// Apps and Notifications read their lists; they do not matter to the notice.
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn() }),
  useFocusEffect: jest.fn(),
  useLocalSearchParams: () => ({}),
}));
jest.mock("@/lib/api/queries/captures", () => ({
  serverNow: () => undefined,
  isNotice: () => false,
  useFeed: () => ({ data: undefined, isPending: true, isError: false, refetch: jest.fn(), dataUpdatedAt: 0 }),
}));
jest.mock("@/features/logs/watch", () => ({ useWatchCaptures: jest.fn() }));
jest.mock("@/lib/api/queries/templates", () => ({ useTemplates: jest.fn() }));
jest.mock("@/lib/api/queries/apps", () => ({
  useApps: () => ({ data: undefined, isPending: true, isError: false, refetch: jest.fn() }),
  useRefreshApps: () => ({ refreshing: false, refresh: jest.fn() }),
  useRemoveApp: () => ({ mutate: jest.fn() }),
}));

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };

const show = (state: SessionState, ui: ReactElement) => {
  (useSession as jest.Mock).mockReturnValue({ state, error: null, me: undefined, refetch: jest.fn() });
  render(<SafeAreaProvider initialMetrics={METRICS}>{ui}</SafeAreaProvider>);
};

describe("Read-only notice in the tab shell", () => {
  it.each([
    ["Apps", <AppsScreen key="apps" />],
    ["Notifications", <NotificationsScreen key="notifications" />],
  ])("%s says changes are off for a read-only account", (_name, ui) => {
    show("readOnly", ui);
    expect(screen.getByText("Read-only")).toBeOnTheScreen();
  });

  it("stays out of the way for a normal account", () => {
    show("ready", <AppsScreen />);
    expect(screen.queryByText("Read-only")).toBeNull();
  });
});
