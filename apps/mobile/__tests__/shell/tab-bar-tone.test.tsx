// The bar has one look on every tab (FloatingTabBar): the layout hands it no ground. Home's share of the screen
// (`homeShown`, 1 on Home, 0 on a page over it: Home's own transition moves it in between, a tab switch sets it from
// the stack) is Home's alone. The tabs draw no status bar of their own: Notifications is on the page in the app's
// scheme, so the root's (ThemeRoot, the theme's statusBar) is right over it, and over the veil, which follows the page.
import { act, renderRouter, screen } from "expo-router/testing-library";
import { router, Stack, useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { StyleSheet, Text } from "react-native";

import TabsLayout from "../../app/(tabs)/_layout";
import { useFlowToast } from "@/features/numbers/FlowToast";
import { useHomeShown } from "@/features/shell/home-shown";
import { useUndo } from "@/features/shell/UndoRing";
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
jest.mock("@/lib/activity", () => ({ useActivityHeartbeat: () => {} }));
// The first-open tour (round 93) is its own test (__tests__/onboarding).
jest.mock("@/features/onboarding/Tour", () => ({ TourHost: () => null }));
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
  it("is the root's, which follows the scheme: the tabs set none of their own, recording or not", () => {
    renderRouter(routes, { initialUrl: "/notifications" });
    expect(screen.queryByText(/^status:/)).toBeNull();
    act(() => useDockStore.setState({ phase: "recording" }));
    expect(screen.queryByText(/^status:/)).toBeNull();
    act(() => useDockStore.setState({ phase: "idle" }));
  });
});

// Round 88's phone check: a ring drawn by the screen sat under the bar's fades and Notifications' TabBarEdge, faint. It
// is drawn once, in the dock's layer, after the bar and its fades, and stacked over them.
describe("the undo ring", () => {
  /** Everything drawn, in drawing order: each text and each testID. */
  const order = (): string[] => {
    const out: string[] = [];
    const walk = (n: unknown) => {
      if (typeof n === "string") return void out.push(n);
      if (!n || typeof n !== "object") return;
      if (Array.isArray(n)) return void n.forEach(walk);
      const node = n as { props?: { testID?: string }; children?: unknown };
      if (node.props?.testID) out.push(node.props.testID);
      walk(node.children);
    };
    walk(screen.toJSON());
    return out;
  };
  const place = () => StyleSheet.flatten(screen.getByTestId("undo-ring-place").props.style);
  afterEach(() => {
    act(() => useUndo.setState({ offer: null, told: false }));
    act(() => useFlowToast.setState({ covered: 0 }));
  });

  it("is drawn after the bar and the page, over their fades, on Notifications, Home and an app's page", () => {
    renderRouter(routes, { initialUrl: "/notifications" });
    act(() => useUndo.getState().offerUndo("Done", jest.fn()));
    const drawn = order();
    expect(drawn.indexOf("undo-ring-place")).toBeGreaterThan(drawn.indexOf("bar:same"));
    expect(drawn.indexOf("undo-ring-place")).toBeGreaterThan(drawn.indexOf("notifications"));
    expect(place()).toMatchObject({ position: "absolute", left: 16, zIndex: 1 });
    act(() => router.push("/apps"));
    expect(screen.getAllByTestId("undo-ring")).toHaveLength(1);
    act(() => router.push("/apps/expenses"));
    expect(order().indexOf("undo-ring-place")).toBeGreaterThan(order().indexOf("app page"));
  });

  it("stands over Data's own bar where the dock is off", () => {
    renderRouter(routes, { initialUrl: "/apps/expenses?view=data" });
    act(() => useUndo.getState().offerUndo("Deleted", jest.fn()));
    // Data's bar: 64 and the phone's foot (34 at least), then 16 above it.
    expect(place().bottom).toBe(64 + 34 + 16);
  });

  it("steps aside under a preview card's dim, which draws its own, and while recording", () => {
    renderRouter(routes, { initialUrl: "/notifications" });
    act(() => useUndo.getState().offerUndo("Done", jest.fn()));
    act(() => useFlowToast.setState({ covered: 1 }));
    expect(screen.queryByTestId("undo-ring")).toBeNull();
    act(() => useFlowToast.setState({ covered: 0 }));
    expect(screen.getByTestId("undo-ring")).toBeOnTheScreen();
    act(() => useDockStore.setState({ phase: "recording" }));
    expect(screen.queryByTestId("undo-ring")).toBeNull();
  });
});
