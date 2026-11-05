// A cold start on a deep link: expo-router mounts the launch route directly (app/index.tsx is not in the stack), and
// /api/me has not answered yet, so the session is "loading". The gates must wait in place, not redirect to "/", or the
// route and its params are lost and the user lands on Apps.
import { act, renderRouter, screen } from "expo-router/testing-library";
import { useLocalSearchParams, Stack } from "expo-router";
import { Text } from "react-native";

import Home from "../../app/index";
import TabsLayout from "../../app/(tabs)/_layout";
import SettingsLayout from "../../app/settings/_layout";
import ChatsScreen from "../../app/chats/index";
import LogsRedirect from "../../app/logs";
import type { SessionState } from "@/lib/auth/session";

// The session is a tiny external store, so a test can move it from "loading" to an answer like /api/me would.
let mockState: SessionState = "loading";
const mockListeners = new Set<() => void>();
// The tab bar reads the app in front; no app is in front here.
jest.mock("@/lib/api/queries/apps", () => ({ useAppBundle: () => ({ data: undefined }) }));
jest.mock("@/lib/auth/session", () => {
  const { useSyncExternalStore } = jest.requireActual<typeof import("react")>("react");
  const subscribe = (listener: () => void) => {
    mockListeners.add(listener);
    return () => mockListeners.delete(listener);
  };
  return {
    useSession: () => ({
      state: useSyncExternalStore(subscribe, () => mockState),
      error: undefined,
      me: undefined,
      refetch: () => {},
    }),
  };
});
const answer = (state: SessionState) =>
  act(() => {
    mockState = state;
    for (const listener of mockListeners) listener();
  });

// expo-router/testing-library re-mocks Reanimated without useReducedMotion, which every stack's motion
// (ui/motion.ts useStackMotion) and PressableScale (Settings' back button) call. Motion is on in tests; a plain
// Pressable is enough for routing.
// eslint-disable-next-line @typescript-eslint/no-require-imports
Object.assign(require("react-native-reanimated"), { useReducedMotion: () => false });
jest.mock("@/ui/Pressable", () => ({
  PressableScale: jest.requireActual<typeof import("react-native")>("react-native").Pressable,
}));
jest.mock("@/features/shell/FloatingTabBar", () => ({
  ...jest.requireActual("@/features/shell/FloatingTabBar"),
  FloatingTabBar: () => null,
  useFloatingTabBarInset: () => 0,
}));
jest.mock("@/lib/activity", () => ({ useActivityHeartbeat: () => {} }));
// The bar's Unsaved count reads the capture log; these tests draw no bar of their own.
jest.mock("@/lib/api/queries/captures", () => ({ useUnsavedCount: () => 0 }));
jest.mock("@/features/capture/Dock", () => ({
  DockProvider: ({ children }: { children: React.ReactNode }) => children,
  DockOrb: () => null,
  DockOverlay: () => null,
}));
jest.mock("@/features/onboarding/useOnboarding", () => ({ useOnboardingOnce: () => {} }));
jest.mock("@/features/logs/ChatsList", () => ({
  ChatsList: () => {
    const { Text: RNText } = jest.requireActual<typeof import("react-native")>("react-native");
    return <RNText>chats-list</RNText>;
  },
}));

function NotificationsScreen() {
  const { entry } = useLocalSearchParams<{ entry?: string }>();
  return <Text>{`notifications entry:${entry ?? "none"}`}</Text>;
}

const routes = {
  _layout: () => <Stack screenOptions={{ headerShown: false }} />,
  index: Home,
  "sign-in": () => <Text>sign-in</Text>,
  "(tabs)/_layout": TabsLayout,
  "(tabs)/apps/index": () => <Text>apps</Text>,
  "(tabs)/notifications/index": NotificationsScreen,
  logs: LogsRedirect,
  "settings/_layout": SettingsLayout,
  "settings/index": () => <Text>settings</Text>,
  "settings/delete-account": () => <Text>delete-account</Text>,
  "chats/index": ChatsScreen,
};

beforeEach(() => {
  mockState = "loading";
  mockListeners.clear();
});

describe("cold start on a deep link", () => {
  it("keeps storelah://notifications?entry=42 while /api/me loads, then shows that entry", async () => {
    const router = renderRouter(routes, { initialUrl: "/notifications?entry=42" });
    expect(screen.getByLabelText("Loading")).toBeOnTheScreen();
    expect(router.getPathname()).toBe("/notifications");

    await answer("ready");
    expect(router.getPathname()).toBe("/notifications");
    expect(router.getSearchParams()).toEqual({ entry: "42" });
    expect(screen.getByText("notifications entry:42")).toBeOnTheScreen();
    expect(screen.queryByText("apps")).toBeNull();
  });

  it("takes the older storelah://logs?entry=42 to Notifications with the same entry", async () => {
    const router = renderRouter(routes, { initialUrl: "/logs?entry=42" });
    expect(screen.getByLabelText("Loading")).toBeOnTheScreen();
    expect(router.getPathname()).toBe("/notifications");

    await answer("ready");
    expect(router.getPathname()).toBe("/notifications");
    expect(router.getSearchParams()).toEqual({ entry: "42" });
    expect(screen.getByText("notifications entry:42")).toBeOnTheScreen();
  });

  it.each([
    ["/settings", "settings"],
    ["/chats", "chats-list"],
  ])("keeps %s while /api/me loads", async (initialUrl, text) => {
    const router = renderRouter(routes, { initialUrl });
    expect(screen.getByLabelText("Loading")).toBeOnTheScreen();

    await answer("readOnly");
    expect(router.getPathname()).toBe(initialUrl);
    expect(screen.getByText(text)).toBeOnTheScreen();
  });

  it("still sends a signed-out answer back through the gate to sign-in", async () => {
    const router = renderRouter(routes, { initialUrl: "/notifications?entry=42" });
    await answer("signedOut");
    expect(router.getPathname()).toBe("/sign-in");
    expect(screen.getByText("sign-in")).toBeOnTheScreen();
  });
});
