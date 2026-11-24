// The bar has one look on every tab (FloatingTabBar): the layout hands it no ground. Home's share of the screen
// (`homeShown`, 1 on Home, 0 on a page over it: Home's own transition moves it in between, a tab switch sets it from
// the stack) is Home's alone. The status bar's text is light over Notifications' black, and dark again over the light
// recording veil.
import { act, renderRouter, screen } from "expo-router/testing-library";
import { router, Stack, useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { Text } from "react-native";

import TabsLayout from "../../app/(tabs)/_layout";
import { useHomeShown } from "@/features/shell/home-shown";
import { useDockStore } from "@/store/dock";
import { useHomeStore } from "@/store/home";

jest.mock("@/lib/auth/session", () => ({
  useSession: () => ({ state: "ready", error: undefined, me: undefined, refetch: () => {} }),
}));
// expo-router/testing-library re-mocks Reanimated without useReducedMotion (ui/motion.ts useStackMotion).
// eslint-disable-next-line @typescript-eslint/no-require-imports
Object.assign(require("react-native-reanimated"), { useReducedMotion: () => false });
// The bar shows whatever look props the layout hands it: none, on every tab.
jest.mock("@/features/shell/FloatingTabBar", () => {
  const { Text: RNText } = jest.requireActual<typeof import("react-native")>("react-native");
  return {
    ...jest.requireActual("@/features/shell/FloatingTabBar"),
    FloatingTabBar: (p: Record<string, unknown>) =>
      p.hidden ? null : <RNText>{`bar:${"tone" in p || "band" in p ? "ground" : "same"}`}</RNText>,
    useFloatingTabBarInset: () => 0,
  };
});
// Home's share of the screen, as the shell holds it, for the test to read.
let mockShown: { get: () => number; set: (v: number) => void } | undefined;
// The status bar shows the style it is given (the root's dark one is not in these routes).
jest.mock("expo-status-bar", () => {
  const { Text: RNText } = jest.requireActual<typeof import("react-native")>("react-native");
  return { StatusBar: ({ style }: { style?: string }) => <RNText>{`status:${style}`}</RNText> };
});
jest.mock("@/features/capture/Veil", () => ({ DockVeil: () => null }));
let mockBand = true;
jest.mock("@/features/logs/ground", () => ({ useNotificationsOnBand: () => mockBand }));
jest.mock("@/lib/activity", () => ({ useActivityHeartbeat: () => {} }));
// The bar's Unsaved count reads the capture log; these tests draw no bar of their own.
jest.mock("@/lib/api/queries/captures", () => ({ useUnsavedCount: () => 0 }));
// Expenses has a fixed layout and draws its own bottom bar on Data; Gym is an older app.
jest.mock("@/lib/api/queries/apps", () => ({
  useAppBundle: (slug: string) => ({
    data: slug ? { app: { config: slug === "expenses" ? { layout: { fixed: true } } : null } } : undefined,
  }),
}));
jest.mock("@/features/capture/Dock", () => ({
  DockProvider: ({ children }: { children: React.ReactNode }) => children,
  DockOrb: () => null,
  DockOverlay: () => null,
}));

/** Home marks itself as the screen in front while it is focused, as HomeScreen does. */
function Home() {
  mockShown = useHomeShown();
  const setFocused = useHomeStore((s) => s.setFocused);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, [setFocused]),
  );
  return <Text>home</Text>;
}

/** An app's page, reading Home's share of the screen as the shell holds it. */
function AppPage() {
  mockShown = useHomeShown();
  return <Text>app page</Text>;
}

const routes = {
  _layout: () => <Stack screenOptions={{ headerShown: false }} />,
  "(tabs)/_layout": TabsLayout,
  "(tabs)/apps/_layout": () => <Stack screenOptions={{ headerShown: false }} />,
  "(tabs)/apps/index": Home,
  "(tabs)/apps/[slug]": AppPage,
  // Its own stack, as in the app (app/(tabs)/notifications/_layout.tsx), so the tab is named "notifications".
  "(tabs)/notifications/_layout": () => <Stack screenOptions={{ headerShown: false }} />,
  "(tabs)/notifications/index": () => <Text>notifications</Text>,
};

beforeEach(() => {
  useHomeStore.getState().setFocused(false);
  useDockStore.setState({ phase: "idle" });
});

describe("the floating bar", () => {
  it("looks the same on Home, on Notifications and back on Home", () => {
    renderRouter(routes, { initialUrl: "/apps" });
    expect(screen.getByText("bar:same")).toBeOnTheScreen();
    expect(mockShown?.get()).toBe(1);

    act(() => router.push("/notifications"));
    expect(screen.getByText("bar:same")).toBeOnTheScreen();
    // Home, hidden with its tab, reports itself gone.
    act(() => mockShown?.set(0));

    // Back on the Apps tab, Home is shown again without a transition of its own: the stack says where it is.
    act(() => router.push("/apps"));
    expect(screen.getByText("home")).toBeOnTheScreen();
    expect(screen.getByText("bar:same")).toBeOnTheScreen();
    expect(mockShown?.get()).toBe(1);
  });

  it("shows on a fixed app's page and goes on its Data, as a switch of view in place", () => {
    renderRouter(routes, { initialUrl: "/apps/expenses" });
    expect(screen.getByText("app page")).toBeOnTheScreen();
    expect(screen.getByText("bar:same")).toBeOnTheScreen();

    act(() => router.setParams({ view: "data" }));
    expect(screen.queryByText("bar:same")).toBeNull();

    act(() => router.setParams({ view: undefined }));
    expect(screen.getByText("bar:same")).toBeOnTheScreen();
  });

  it("is off when the app opens straight on a fixed app's Data, and on Notifications over it", () => {
    renderRouter(routes, { initialUrl: "/apps/expenses?view=data" });
    expect(screen.queryByText("bar:same")).toBeNull();

    act(() => router.push("/notifications"));
    expect(screen.getByText("bar:same")).toBeOnTheScreen();
  });

  it("stays on an older app's Data, with the mic and both tabs", () => {
    renderRouter(routes, { initialUrl: "/apps/gym?view=data" });
    expect(screen.getByText("bar:same")).toBeOnTheScreen();
  });

  it("starts with Home hidden when the app opens on a page with Home under it, never drawn", () => {
    renderRouter(routes, { initialUrl: "/apps/gym" });
    expect(screen.getByText("bar:same")).toBeOnTheScreen();
    expect(mockShown?.get()).toBe(0);
  });
});

describe("the status bar over Notifications", () => {
  it("is light on its black, and gives way to the root's dark text over the recording veil and off the tab", () => {
    mockBand = true;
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

  it("keeps the root's dark text on the light page (light mode)", () => {
    mockBand = false;
    renderRouter(routes, { initialUrl: "/notifications" });
    expect(screen.queryByText("status:light")).toBeNull();
    mockBand = true;
  });
});
