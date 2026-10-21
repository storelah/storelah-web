// The capture orb only drifts while the tabs show (DockOrb → useOrbAwake → GlassOrb `awake`): a root screen or sheet
// over the tabs (Settings, Build, a capture's detail) puts it to sleep, and going back wakes it. Waking it must not
// get in the way of where the person is going: Build's Open App closes Build onto the new app's screen.
import { act, renderRouter, screen } from "expo-router/testing-library";
import { router, Stack } from "expo-router";
import type { ReactNode } from "react";
import { Text } from "react-native";

import TabsLayout from "../../app/(tabs)/_layout";

jest.mock("@/lib/auth/session", () => ({
  useSession: () => ({ state: "ready", error: undefined, me: undefined, refetch: () => {} }),
}));
// expo-router/testing-library re-mocks Reanimated without useReducedMotion (ui/motion.ts useStackMotion).
// eslint-disable-next-line @typescript-eslint/no-require-imports
Object.assign(require("react-native-reanimated"), { useReducedMotion: () => false });
// The bar draws only its orb slot, so the test can read what the layout hands the orb.
jest.mock("@/features/shell/FloatingTabBar", () => ({
  ...jest.requireActual("@/features/shell/FloatingTabBar"),
  FloatingTabBar: ({ orb }: { orb: ReactNode }) => orb,
  useFloatingTabBarInset: () => 0,
}));
jest.mock("@/features/capture/Veil", () => ({ DockVeil: () => null }));
jest.mock("@/lib/activity", () => ({ useActivityHeartbeat: () => {} }));
// The bar's Unsaved count reads the capture log; these tests draw no bar of their own.
jest.mock("@/lib/api/queries/captures", () => ({ useUnsavedCount: () => 0 }));
jest.mock("@/features/onboarding/useOnboarding", () => ({ useOnboardingOnce: () => {} }));
jest.mock("@/features/capture/Dock", () => {
  const { Text: RNText } = jest.requireActual<typeof import("react-native")>("react-native");
  return {
    DockProvider: ({ children }: { children: ReactNode }) => children,
    DockOrb: function DockOrb() {
      const { useOrbAwake } =
        jest.requireActual<typeof import("@/features/capture/orbAwake")>("@/features/capture/orbAwake");
      return <RNText>{`orb awake:${useOrbAwake()}`}</RNText>;
    },
    DockOverlay: () => null,
  };
});

const routes = {
  _layout: () => <Stack screenOptions={{ headerShown: false }} />,
  "(tabs)/_layout": TabsLayout,
  "(tabs)/apps/_layout": () => <Stack screenOptions={{ headerShown: false }} />,
  "(tabs)/apps/index": () => <Text>apps</Text>,
  "(tabs)/apps/[slug]": () => <Text>the new app</Text>,
  "(tabs)/notifications/index": () => <Text>notifications</Text>,
  "settings/index": () => <Text>settings</Text>,
  "build/index": () => <Text>build</Text>,
};

describe("the orb over the tabs", () => {
  it("sleeps while a screen covers the tabs and wakes when it goes", () => {
    renderRouter(routes, { initialUrl: "/apps" });
    expect(screen.getByText("orb awake:true")).toBeOnTheScreen();

    act(() => router.push("/settings"));
    expect(screen.getByText("orb awake:false", { includeHiddenElements: true })).toBeTruthy();

    act(() => router.back());
    expect(screen.getByText("orb awake:true")).toBeOnTheScreen();
  });

  it("stays awake switching between the tabs", () => {
    renderRouter(routes, { initialUrl: "/apps" });
    act(() => router.push("/notifications"));
    expect(screen.getByText("orb awake:true")).toBeOnTheScreen();
  });

  it("lets Open App close Build onto the new app's screen", () => {
    renderRouter(routes, { initialUrl: "/apps" });
    act(() => router.push("/build"));
    expect(screen.getByText("orb awake:false", { includeHiddenElements: true })).toBeTruthy();

    act(() => router.dismissTo("/apps/expenses"));
    expect(screen.getByText("the new app")).toBeOnTheScreen();
    expect(screen.getByText("orb awake:true")).toBeOnTheScreen();
  });
});
