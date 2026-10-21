import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { renderHook } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { AccessibilityInfo, StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { router } from "expo-router";

import { DARK_INK, HOME } from "@/ui/tokens";

import {
  atHome,
  FloatingTabBar,
  TAB_BAR_HEIGHT,
  TabBarEdge,
  useFloatingTabBarInset,
  useTabBarEdgeInset,
  type FloatingTabBarProps,
} from "@/features/shell/FloatingTabBar";

jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));

type Listener = (on: boolean) => void;
let listeners: Listener[] = [];
const remove = jest.fn();

function mockReduceTransparency(on: boolean) {
  jest.spyOn(AccessibilityInfo, "isReduceTransparencyEnabled").mockResolvedValue(on);
  jest.spyOn(AccessibilityInfo, "addEventListener").mockImplementation(((_event: string, cb: Listener) => {
    listeners.push(cb);
    return { remove };
  }) as unknown as typeof AccessibilityInfo.addEventListener);
}

function props(index = 0, apps?: { index: number; routes: { name: string }[] }) {
  const navigation = { emit: jest.fn(() => ({ defaultPrevented: false })), navigate: jest.fn() };
  const p = {
    state: {
      index,
      routes: [
        { key: "apps-1", name: "apps", params: undefined, state: apps },
        { key: "notifications-1", name: "notifications", params: undefined },
      ],
    },
    navigation,
    descriptors: {},
    insets: { top: 0, bottom: 34, left: 0, right: 0 },
  } as unknown as FloatingTabBarProps;
  return { p, navigation };
}

afterEach(() => {
  listeners = [];
  jest.restoreAllMocks();
});

describe("FloatingTabBar", () => {
  it("is blurred glass on iOS (snapshot)", async () => {
    mockReduceTransparency(false);
    const { toJSON } = render(<FloatingTabBar {...props().p} />);
    await waitFor(() => expect(AccessibilityInfo.isReduceTransparencyEnabled).toHaveBeenCalled());
    expect(screen.getByTestId("tab-bar-blur")).toBeOnTheScreen();
    expect(toJSON()).toMatchSnapshot();
  });

  it("is opaque under Reduce Transparency, and follows the setting live (snapshot)", async () => {
    mockReduceTransparency(true);
    const { toJSON, unmount } = render(<FloatingTabBar {...props().p} />);
    // Let the mocked isReduceTransparencyEnabled() promise resolve and its setState render.
    await act(async () => {});
    expect(screen.queryByTestId("tab-bar-blur")).toBeNull();
    expect(toJSON()).toMatchSnapshot();
    act(() => listeners.forEach((cb) => cb(false)));
    expect(screen.getByTestId("tab-bar-blur")).toBeOnTheScreen();
    unmount();
    expect(remove).toHaveBeenCalled();
  });

  it("names its tabs and the orb, marks the current tab, and switches tabs", async () => {
    mockReduceTransparency(false);
    const { p, navigation } = props(0);
    render(<FloatingTabBar {...p} />);
    await waitFor(() => expect(AccessibilityInfo.isReduceTransparencyEnabled).toHaveBeenCalled());
    expect(screen.getByRole("tab", { name: "Apps", selected: true })).toBeOnTheScreen();
    expect(screen.getByRole("tab", { name: "Notifications", selected: false })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Capture" })).toBeOnTheScreen();

    fireEvent(screen.getByRole("tab", { name: "Notifications" }), "accessibilityAction", {
      nativeEvent: { actionName: "activate" },
    });
    expect(navigation.navigate).toHaveBeenCalledWith("notifications", undefined);
    fireEvent(screen.getByRole("tab", { name: "Apps" }), "accessibilityAction", {
      nativeEvent: { actionName: "activate" },
    });
    expect(navigation.navigate).toHaveBeenCalledTimes(1);
  });

  it("opens the apps grid from Apps on Home, and pops back to Home from deeper in the Apps tab", async () => {
    mockReduceTransparency(false);
    const home = props(0, { index: 0, routes: [{ name: "index" }] });
    const { unmount } = render(<FloatingTabBar {...home.p} />);
    await waitFor(() => expect(AccessibilityInfo.isReduceTransparencyEnabled).toHaveBeenCalled());
    fireEvent(screen.getByRole("tab", { name: "Apps" }), "accessibilityAction", {
      nativeEvent: { actionName: "activate" },
    });
    expect(router.push).toHaveBeenCalledWith("/apps/all_apps");
    expect(home.navigation.emit).not.toHaveBeenCalled();
    unmount();

    (router.push as jest.Mock).mockClear();
    const grid = props(0, { index: 1, routes: [{ name: "index" }, { name: "all_apps" }] });
    render(<FloatingTabBar {...grid.p} />);
    fireEvent(screen.getByRole("tab", { name: "Apps" }), "accessibilityAction", {
      nativeEvent: { actionName: "activate" },
    });
    // The tab press the native stack answers by popping to its first screen.
    expect(grid.navigation.emit).toHaveBeenCalledWith(expect.objectContaining({ type: "tabPress" }));
    expect(router.push).not.toHaveBeenCalled();
  });

  it("knows when the Apps tab is on Home", () => {
    const route = (state?: { index: number; routes: { name: string }[] }) =>
      ({ key: "a", name: "apps", state }) as unknown as Parameters<typeof atHome>[0];
    expect(atHome(route())).toBe(true);
    expect(atHome(route({ index: 0, routes: [{ name: "index" }] }))).toBe(true);
    expect(atHome(route({ index: 0, routes: [{ name: "[slug]" }] }))).toBe(false);
    expect(atHome(route({ index: 1, routes: [{ name: "index" }, { name: "[slug]" }] }))).toBe(false);
    // A deep link's partial state, before the stack draws: its last screen is in front.
    expect(atHome(route({ routes: [{ name: "all_apps" }] } as never))).toBe(false);
    expect(atHome(route({ routes: [{ name: "index" }] } as never))).toBe(true);
  });

  const glyph = (id: string) => screen.getByTestId(id).findAll((n) => n.props.color !== undefined)[0]?.props.color;

  // One look on every page, Notifications' own, so switching tabs or pushing a page never changes the bar.
  it.each([
    ["Notifications", 1, "notifications", "apps"],
    ["Home and the Apps pages", 0, "apps", "notifications"],
  ] as const)("is dark glass with a hairline edge and the selected tab's capsule on %s", async (_, index, on, off) => {
    mockReduceTransparency(false);
    render(<FloatingTabBar {...props(index).p} />);
    await waitFor(() => expect(AccessibilityInfo.isReduceTransparencyEnabled).toHaveBeenCalled());
    expect(screen.getByTestId("tab-bar-blur")).toBeOnTheScreen();
    expect(screen.UNSAFE_queryAllByProps({ tint: "systemChromeMaterialDark" }).length).toBeGreaterThan(0);
    expect(screen.UNSAFE_queryAllByProps({ tint: "systemChromeMaterialLight" })).toHaveLength(0);
    const glass = StyleSheet.flatten(screen.getByTestId("tab-bar-glass").props.style);
    expect(glass.backgroundColor).toBeUndefined();
    expect(glass.borderWidth).toBe(StyleSheet.hairlineWidth);
    expect(glass.borderColor).toBe(DARK_INK.line);
    expect(screen.queryByTestId("tab-bar-band")).toBeNull();
    // The selected tab sits in the dark ground's raised capsule, in white; the other is grey.
    expect(StyleSheet.flatten(screen.getByTestId(`tab-${on}-capsule`).props.style).backgroundColor).toBe(
      DARK_INK.surface2,
    );
    expect(screen.queryByTestId(`tab-${off}-capsule`)).toBeNull();
    expect(glyph(`tab-${on}-glyph`)).toBe(DARK_INK.ink);
    expect(glyph(`tab-${off}-glyph`)).toBe(DARK_INK.ink2);
  });

  it("is the dark ground's raised surface under Reduce Transparency, edge kept", async () => {
    mockReduceTransparency(true);
    render(<FloatingTabBar {...props(0).p} />);
    await act(async () => {});
    expect(screen.queryByTestId("tab-bar-blur")).toBeNull();
    const glass = StyleSheet.flatten(screen.getByTestId("tab-bar-glass").props.style);
    expect(glass.backgroundColor).toBe(DARK_INK.surface);
    expect(glass.backgroundColor).not.toBe(HOME.band);
    expect(glass.borderColor).toBe(DARK_INK.line);
    expect(glass.borderWidth).toBe(StyleSheet.hairlineWidth);
  });

  it("fades a dark list into its black from a little above the bar, letting touches through", () => {
    const metrics = {
      frame: { x: 0, y: 0, width: 390, height: 844 },
      insets: { top: 0, bottom: 34, left: 0, right: 0 },
    };
    const wrapper = ({ children }: { children: ReactNode }) => (
      <SafeAreaProvider initialMetrics={metrics}>{children}</SafeAreaProvider>
    );
    const bar = renderHook(() => useFloatingTabBarInset(), { wrapper }).result.current;
    const list = renderHook(() => useTabBarEdgeInset(), { wrapper }).result.current;
    render(<TabBarEdge />, { wrapper });
    const edge = screen.getByTestId("tab-bar-edge");
    const style = StyleSheet.flatten(edge.props.style);
    expect(edge.props.pointerEvents).toBe("none");
    expect(style).toMatchObject({ position: "absolute", left: 0, right: 0, bottom: 0 });
    expect(style.experimental_backgroundImage).toBe(HOME.edge);
    // It starts 24 pt above the bar's own inset (pill, its gap to the edge, breathing room), and a list drawn with it
    // pads its end by all of it, so the last row comes to rest clear of the fade.
    expect(bar).toBe(TAB_BAR_HEIGHT + 34 + 8);
    expect(style.height).toBe(bar + 24);
    expect(list).toBe(style.height);
  });

  it("holds its tabs still while locked (recording), but not the orb", async () => {
    mockReduceTransparency(false);
    const { p, navigation } = props(0);
    render(<FloatingTabBar {...p} locked />);
    await waitFor(() => expect(AccessibilityInfo.isReduceTransparencyEnabled).toHaveBeenCalled());
    for (const name of ["Apps", "Notifications"]) {
      const tab = screen.getByRole("tab", { name, disabled: true });
      fireEvent(tab, "accessibilityAction", { nativeEvent: { actionName: "activate" } });
    }
    expect(navigation.emit).not.toHaveBeenCalled();
    expect(navigation.navigate).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Capture" })).toBeOnTheScreen();
  });

  it("shows a red dot on the bell while captures are Unsaved, and says how many", async () => {
    mockReduceTransparency(false);
    const { p } = props(0);
    const { rerender } = render(<FloatingTabBar {...p} unsaved={2} />);
    await waitFor(() => expect(AccessibilityInfo.isReduceTransparencyEnabled).toHaveBeenCalled());
    expect(screen.getByRole("tab", { name: "Notifications, 2 unsaved" })).toBeOnTheScreen();
    const dot = StyleSheet.flatten(screen.getByTestId("tab-notifications-unsaved").props.style);
    expect(dot).toMatchObject({ backgroundColor: DARK_INK.bad, borderColor: DARK_INK.surface });
    // In front, the ring takes the selected capsule's grey.
    rerender(<FloatingTabBar {...props(1).p} unsaved={1} />);
    expect(StyleSheet.flatten(screen.getByTestId("tab-notifications-unsaved").props.style).borderColor).toBe(
      DARK_INK.surface2,
    );
    rerender(<FloatingTabBar {...p} unsaved={0} />);
    expect(screen.queryByTestId("tab-notifications-unsaved")).toBeNull();
    expect(screen.getByRole("tab", { name: "Notifications" })).toBeOnTheScreen();
  });

  it("steps aside when hidden", () => {
    mockReduceTransparency(false);
    render(<FloatingTabBar {...props().p} hidden />);
    expect(screen.queryByTestId("tab-bar")).toBeNull();
  });

  it.each([
    [34, 34],
    [0, 12],
  ])("reserves the pill's space for tab screens (inset bottom %i)", (insetBottom, dock) => {
    mockReduceTransparency(false);
    const metrics = {
      frame: { x: 0, y: 0, width: 390, height: 844 },
      insets: { top: 0, bottom: insetBottom, left: 0, right: 0 },
    };
    const wrapper = ({ children }: { children: ReactNode }) => (
      <SafeAreaProvider initialMetrics={metrics}>{children}</SafeAreaProvider>
    );
    const { result } = renderHook(() => useFloatingTabBarInset(), { wrapper });

    const p = props().p;
    render(<FloatingTabBar {...p} insets={{ ...p.insets, bottom: insetBottom }} />);
    const pill = StyleSheet.flatten(screen.getByTestId("tab-bar").props.style);
    const dockStyle = StyleSheet.flatten(screen.getByTestId("tab-bar-dock").props.style);
    expect(pill.height).toBe(TAB_BAR_HEIGHT);
    expect(dockStyle.bottom).toBe(dock);
    // Pill plus its gap to the edge, plus breathing room above it.
    expect(result.current).toBe(pill.height + dockStyle.bottom + 8);
  });
});
