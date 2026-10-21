import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { renderHook } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { AccessibilityInfo, StyleSheet } from "react-native";
import type { SharedValue } from "react-native-reanimated";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { router } from "expo-router";

import { DARK_INK, HOME } from "@/ui/tokens";

import {
  atHome,
  DOCK_FADE,
  DOCK_HEIGHT,
  DockSideButton,
  FloatingTabBar,
  ORB_RISE,
  ORB_SIZE,
  SIDE_GAP,
  SIDE_SIZE,
  TAB_BAR_HEIGHT,
  TAB_BAR_WIDTH,
  TabBarEdge,
  UNSAVED_DOT,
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
    // A dark wash over the glass, so the pill stays dark over a white app page.
    expect(screen.getByTestId("tab-bar-tint")).toHaveStyle({ backgroundColor: HOME.dockTint });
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

  // The opacity the glyph is drawn at (none: full).
  const opacity = (id: string) =>
    screen
      .getByTestId(id)
      .findAll((n) => StyleSheet.flatten(n.props.style)?.opacity !== undefined)
      .map((n) => StyleSheet.flatten(n.props.style).opacity)[0];

  // One look on every page, Notifications' own, so switching tabs or pushing a page never changes the bar.
  it.each([
    ["Notifications", 1, "notifications", "apps"],
    ["Home and the Apps pages", 0, "apps", "notifications"],
  ] as const)("is dark glass with a hairline edge and a dot under the current tab on %s", async (_, index, on, off) => {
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
    // No capsule: bare white glyphs, the current one with a white dot under it, the other at 60 %.
    expect(screen.queryByTestId(`tab-${on}-capsule`)).toBeNull();
    const dot = StyleSheet.flatten(screen.getByTestId(`tab-${on}-dot`).props.style);
    expect(dot).toMatchObject({ width: 4, height: 4, backgroundColor: DARK_INK.ink });
    expect(screen.queryByTestId(`tab-${off}-dot`)).toBeNull();
    const color = (id: string) => screen.getByTestId(id).findAll((n) => n.props.color !== undefined)[0]?.props.color;
    expect(color(`tab-${on}-glyph`)).toBe(DARK_INK.ink);
    expect(color(`tab-${off}-glyph`)).toBe(DARK_INK.ink);
    expect(opacity(`tab-${on}-glyph`)).toBeUndefined();
    expect(opacity(`tab-${off}-glyph`)).toBe(0.6);
  });

  it("is a compact dock: a 216 × 52 pill with the orb raised over its top edge, a tab either side of it", async () => {
    mockReduceTransparency(false);
    render(<FloatingTabBar {...props().p} />);
    await waitFor(() => expect(AccessibilityInfo.isReduceTransparencyEnabled).toHaveBeenCalled());
    const bar = StyleSheet.flatten(screen.getByTestId("tab-bar").props.style);
    const pill = StyleSheet.flatten(screen.getByTestId("tab-bar-glass").props.style);
    const orb = StyleSheet.flatten(screen.getByTestId("tab-bar-orb").props.style);
    expect(bar).toMatchObject({ width: TAB_BAR_WIDTH, height: DOCK_HEIGHT });
    expect(pill).toMatchObject({ height: TAB_BAR_HEIGHT, left: 0, right: 0, top: DOCK_HEIGHT - TAB_BAR_HEIGHT });
    expect(pill.borderRadius).toBeGreaterThanOrEqual(TAB_BAR_HEIGHT / 2);
    // The orb's top 12 pt over the pill's, its centre 16 pt under it, centred across.
    expect(pill.top - orb.top).toBe(ORB_RISE);
    expect(orb.top + ORB_SIZE / 2 - pill.top).toBe(16);
    expect(orb.left + ORB_SIZE / 2).toBe(TAB_BAR_WIDTH / 2);
    // Two 44 pt targets centred in the pill, their glyph centres 40 pt from the orb's edge.
    const apps = StyleSheet.flatten(screen.getByTestId("tab-apps").props.style);
    const bell = StyleSheet.flatten(screen.getByTestId("tab-notifications").props.style);
    for (const t of [apps, bell]) {
      expect(t).toMatchObject({ width: 44, height: 44 });
      expect(t.top + 22).toBe(pill.top + TAB_BAR_HEIGHT / 2);
    }
    expect(orb.left - (apps.left + 22)).toBe(40);
    expect(TAB_BAR_WIDTH - bell.right - 22 - (orb.left + ORB_SIZE)).toBe(40);
  });

  it("fades the band's black in behind the dock as strongly as it is told, letting touches through", async () => {
    mockReduceTransparency(false);
    const { unmount } = render(<FloatingTabBar {...props().p} />);
    await waitFor(() => expect(AccessibilityInfo.isReduceTransparencyEnabled).toHaveBeenCalled());
    expect(screen.queryByTestId("tab-bar-fade")).toBeNull();
    unmount();

    render(<FloatingTabBar {...props().p} fade={{ value: 1, get: () => 1 } as unknown as SharedValue<number>} />);
    const fade = screen.getByTestId("tab-bar-fade");
    const style = StyleSheet.flatten(fade.props.style);
    expect(fade.props.pointerEvents).toBe("none");
    expect(style).toMatchObject({ position: "absolute", left: 0, right: 0, bottom: 0, height: DOCK_FADE });
    expect(style.experimental_backgroundImage).toBe("linear-gradient(to bottom, rgba(10, 10, 10, 0) 0%, #0a0a0a 100%)");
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
    // It starts 24 pt above the bar's own inset (the dock up to its badge, its gap to the edge, breathing room), and a
    // list drawn with it pads its end by all of it, so the last row comes to rest clear of the fade.
    expect(bar).toBe(DOCK_HEIGHT + 16 + 8);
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
    // 8 pt with a 2 pt ring, at the glyph's top right, in the glyph's own box: never dimmed with an idle glyph.
    expect(dot).toMatchObject({ width: UNSAVED_DOT + 4, height: UNSAVED_DOT + 4, top: -1, right: -1 });
    const glyph = screen.getByTestId("tab-notifications-glyph");
    expect(screen.getByTestId("tab-notifications-unsaved").parent?.parent).toBe(glyph);
    expect(StyleSheet.flatten(glyph.props.style)?.opacity).toBeUndefined();
    // In front (no dot under an idle glyph's dim either way), the ring stays the bar's dark.
    rerender(<FloatingTabBar {...props(1).p} unsaved={1} />);
    expect(StyleSheet.flatten(screen.getByTestId("tab-notifications-unsaved").props.style).borderColor).toBe(
      DARK_INK.surface,
    );
    rerender(<FloatingTabBar {...p} unsaved={0} />);
    expect(screen.queryByTestId("tab-notifications-unsaved")).toBeNull();
    expect(screen.getByRole("tab", { name: "Notifications" })).toBeOnTheScreen();
  });

  it("floats a round side button beside the pill on its right, level with it, only when given one", async () => {
    mockReduceTransparency(false);
    const onPress = jest.fn();
    const { rerender } = render(<FloatingTabBar {...props().p} />);
    expect(screen.queryByTestId("tab-bar-side")).toBeNull();
    rerender(
      <FloatingTabBar
        {...props().p}
        side={<DockSideButton icon="table" label="Data" active={false} onPress={onPress} testID="app-data-button" />}
      />,
    );
    await act(async () => {});
    // 52 pt round, as tall as the pill, its left edge 12 pt past the pill's right end: right of the centre by half
    // the pill and the gap. On a 375 pt phone that leaves 375 / 2 − 108 − 12 − 52 = 15.5 pt to the screen's edge.
    expect(SIDE_SIZE).toBe(TAB_BAR_HEIGHT);
    expect(SIDE_GAP).toBe(12);
    expect(screen.getByTestId("tab-bar-side")).toHaveStyle({
      position: "absolute",
      top: DOCK_HEIGHT - TAB_BAR_HEIGHT,
      left: "50%",
      marginLeft: TAB_BAR_WIDTH / 2 + SIDE_GAP,
      width: 52,
      height: 52,
    });
    expect(375 / 2 - TAB_BAR_WIDTH / 2 - SIDE_GAP - SIDE_SIZE).toBe(15.5);
    const button = screen.getByRole("button", { name: "Data" });
    expect(button.props.accessibilityState).toMatchObject({ selected: false });
    expect(screen.queryByTestId("app-data-button-dot")).toBeNull();
    fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("marks the side button active with the tabs' white dot, and is opaque under Reduce Transparency", async () => {
    mockReduceTransparency(true);
    render(<DockSideButton icon="table" label="Back to overview" active onPress={() => {}} testID="app-data-button" />);
    await act(async () => {});
    expect(screen.getByRole("button", { name: "Back to overview" }).props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(screen.getByTestId("app-data-button-dot")).toHaveStyle({ backgroundColor: DARK_INK.ink });
    expect(screen.UNSAFE_queryAllByProps({ tint: "systemChromeMaterialDark" })).toHaveLength(0);
  });

  it("steps aside when hidden", () => {
    mockReduceTransparency(false);
    render(<FloatingTabBar {...props().p} hidden />);
    expect(screen.queryByTestId("tab-bar")).toBeNull();
  });

  it.each([
    // 8 pt over the home indicator, whose top is about 8 pt over the screen's edge.
    [34, 16],
    [0, 12],
  ])("reserves the dock's space for tab screens (inset bottom %i)", (insetBottom, dock) => {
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
    const bar = StyleSheet.flatten(screen.getByTestId("tab-bar").props.style);
    const dockStyle = StyleSheet.flatten(screen.getByTestId("tab-bar-dock").props.style);
    expect(bar.height).toBe(DOCK_HEIGHT);
    expect(dockStyle.bottom).toBe(dock);
    // The dock up to the badge's top plus its gap to the edge, plus breathing room above it.
    expect(result.current).toBe(bar.height + dockStyle.bottom + 8);
  });
});
