// The bar takes its look from the ground of the tab in front (app/(tabs)/_layout.tsx): Home's band holds still under
// it ("band": no pill of its own), Notifications' black list scrolls under it ("dark": the glass pill in the dark
// material; the bare band there was an invisible black strip cutting the rows), and every other page is light. The
// status bar's text is light over Notifications' black, and dark again over the light recording veil.
import { act, renderRouter, screen } from "expo-router/testing-library";
import { router, Stack, useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { Text } from "react-native";

import TabsLayout from "../../app/(tabs)/_layout";
import { useDockStore } from "@/store/dock";
import { useHomeStore } from "@/store/home";

jest.mock("@/lib/auth/session", () => ({
  useSession: () => ({ state: "ready", error: undefined, me: undefined, refetch: () => {} }),
}));
// expo-router/testing-library re-mocks Reanimated without useReducedMotion (ui/motion.ts useStackMotion).
// eslint-disable-next-line @typescript-eslint/no-require-imports
Object.assign(require("react-native-reanimated"), { useReducedMotion: () => false });
// The bar shows only the ground the layout hands it.
jest.mock("@/features/shell/FloatingTabBar", () => {
  const { Text: RNText } = jest.requireActual<typeof import("react-native")>("react-native");
  return {
    FloatingTabBar: ({ tone }: { tone?: string }) => <RNText>{`bar:${tone}`}</RNText>,
    useFloatingTabBarInset: () => 0,
  };
});
// The status bar shows the style it is given (the root's dark one is not in these routes).
jest.mock("expo-status-bar", () => {
  const { Text: RNText } = jest.requireActual<typeof import("react-native")>("react-native");
  return { StatusBar: ({ style }: { style?: string }) => <RNText>{`status:${style}`}</RNText> };
});
jest.mock("@/features/capture/Veil", () => ({ DockVeil: () => null }));
jest.mock("@/lib/activity", () => ({ useActivityHeartbeat: () => {} }));
jest.mock("@/features/onboarding/useOnboarding", () => ({ useOnboardingOnce: () => {} }));
jest.mock("@/features/capture/Dock", () => ({
  DockProvider: ({ children }: { children: React.ReactNode }) => children,
  DockOrb: () => null,
  DockOverlay: () => null,
}));

/** Home marks itself as the screen in front while it is focused, as HomeScreen does. */
function Home() {
  const setFocused = useHomeStore((s) => s.setFocused);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, [setFocused]),
  );
  return <Text>home</Text>;
}

const routes = {
  _layout: () => <Stack screenOptions={{ headerShown: false }} />,
  "(tabs)/_layout": TabsLayout,
  "(tabs)/apps/_layout": () => <Stack screenOptions={{ headerShown: false }} />,
  "(tabs)/apps/index": Home,
  "(tabs)/apps/all_apps": () => <Text>all apps</Text>,
  // Its own stack, as in the app (app/(tabs)/notifications/_layout.tsx), so the tab is named "notifications".
  "(tabs)/notifications/_layout": () => <Stack screenOptions={{ headerShown: false }} />,
  "(tabs)/notifications/index": () => <Text>notifications</Text>,
};

beforeEach(() => {
  useHomeStore.getState().setFocused(false);
  useDockStore.setState({ phase: "idle" });
});

describe("the floating bar's ground", () => {
  it("is Home's band on Home, the dark glass on Notifications, and light on the other pages", () => {
    renderRouter(routes, { initialUrl: "/apps" });
    expect(screen.getByText("bar:band")).toBeOnTheScreen();

    act(() => router.push("/notifications"));
    expect(screen.getByText("bar:dark")).toBeOnTheScreen();

    act(() => router.push("/apps/all_apps"));
    expect(screen.getByText("all apps")).toBeOnTheScreen();
    expect(screen.getByText("bar:light")).toBeOnTheScreen();
  });

  it("follows the tab in front while Home has yet to report that it left", () => {
    renderRouter(routes, { initialUrl: "/notifications" });
    // Home clears its focus in an effect after the switch away from it has drawn.
    act(() => useHomeStore.getState().setFocused(true));
    expect(screen.getByText("bar:dark")).toBeOnTheScreen();
    expect(screen.queryByText("bar:band")).toBeNull();
  });
});

describe("the status bar over Notifications", () => {
  it("is light on its black, and gives way to the root's dark text over the recording veil and off the tab", () => {
    renderRouter(routes, { initialUrl: "/notifications" });
    expect(screen.getByText("status:light")).toBeOnTheScreen();

    // The veil is light: white status bar text would vanish on it.
    act(() => useDockStore.setState({ phase: "recording" }));
    expect(screen.queryByText("status:light")).toBeNull();
    act(() => useDockStore.setState({ phase: "idle" }));
    expect(screen.getByText("status:light")).toBeOnTheScreen();

    act(() => router.push("/apps"));
    expect(screen.getByText("home")).toBeOnTheScreen();
    expect(screen.queryByText("status:light")).toBeNull();
  });
});
