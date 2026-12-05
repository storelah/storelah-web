import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { renderHook } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { AccessibilityInfo, StyleSheet } from "react-native";
import type { SharedValue } from "react-native-reanimated";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { router } from "expo-router";

import { useHomeStore } from "@/store/home";
import { setAppearance } from "@/ui/appearance";
import { DARK_INK, DOCK, DOCK_SHADOW, THEME } from "@/ui/tokens";

import {
  atHome,
  dockShows,
  DOCK_FADE,
  DOCK_GAP,
  DOCK_PILL_WIDTH,
  DOCK_TAB,
  DOCK_HEIGHT,
  FloatingTabBar,
  ORB_SIZE,
  TAB_BAR_HEIGHT,
  TAB_BAR_WIDTH,
  TabBarEdge,
  UNSAVED_DOT,
  useFloatingTabBarInset,
  useTabBarEdgeInset,
  type FloatingTabBarProps,
} from "@/features/shell/FloatingTabBar";
import { dockMaterial } from "@/features/shell/DockGlass";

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
  const navigation = { emit: jest.fn(() => ({ defaultPrevented: false })), navigate: jest.fn(), dispatch: jest.fn() };
  const p = {
    state: {
      index,
      routes: [
        { key: "apps-1", name: "apps", params: undefined, state: apps && { key: "apps-stack", ...apps } },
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

describe("dockShows", () => {
  const fixed = (slug: string) => slug === "expenses";
  const apps = (routes: { name: string; params?: object }[]) =>
    ({ key: "apps-1", name: "apps", state: { index: routes.length - 1, routes } }) as never;

  it("shows on Home, an app's page and Notifications, and before the stack has drawn", () => {
    expect(dockShows(apps([{ name: "index" }]), fixed)).toBe(true);
    expect(dockShows(apps([{ name: "index" }, { name: "[slug]", params: { slug: "gym" } }]), fixed)).toBe(true);
    expect(
      dockShows(apps([{ name: "index" }, { name: "[slug]", params: { slug: "gym", view: "structure" } }]), fixed),
    ).toBe(true);
    expect(dockShows(apps([{ name: "index" }, { name: "[slug]", params: { slug: "gym" } }]), fixed)).toBe(true);
    expect(dockShows({ key: "n", name: "notifications" } as never, fixed)).toBe(true);
    expect(dockShows(undefined, fixed)).toBe(true);
  });

  it("stays off a fixed app's Data, which draws its own bottom bar, and stays on an older app's", () => {
    expect(
      dockShows(apps([{ name: "index" }, { name: "[slug]", params: { slug: "expenses", view: "data" } }]), fixed),
    ).toBe(false);
    expect(dockShows(apps([{ name: "index" }, { name: "[slug]", params: { slug: "gym", view: "data" } }]), fixed)).toBe(
      true,
    );
  });

  it("reads the screen in front of a stack with no index yet (a deep link)", () => {
    const route = {
      key: "apps-1",
      name: "apps",
      state: { routes: [{ name: "index" }, { name: "[slug]", params: { slug: "expenses", view: "data" } }] },
    };
    expect(dockShows(route as never, fixed)).toBe(false);
  });
});

describe("FloatingTabBar", () => {
  afterEach(() => useHomeStore.setState({ appsPage: false, slug: null }));

  it("is the clear Liquid Glass under a light wash where the phone has it, under the glass edge (snapshot)", async () => {
    mockReduceTransparency(false);
    const { toJSON } = render(<FloatingTabBar {...props().p} />);
    await waitFor(() => expect(AccessibilityInfo.isReduceTransparencyEnabled).toHaveBeenCalled());
    // 5 Dec: the clear glass, so the rows show through bent at the rim as on the board, under white .45 (dark black .3);
    // the regular glass under the board's .6 read as a solid block on the phone.
    const glass = screen.getByTestId("tab-bar-glass-liquid");
    expect(glass.props.glassEffectStyle).toBe("clear");
    expect(glass.props.tintColor).toBe(DOCK.light.glass);
    expect([DOCK.light.glass, DOCK.dark.glass]).toEqual(["rgba(255, 255, 255, 0.45)", "rgba(0, 0, 0, 0.3)"]);
    // The blur fallback keeps the board's frost.
    expect(DOCK.light.frost).toBe("rgba(255, 255, 255, 0.6)");
    // Glass Surface's edge over it, which is what reads as glass once the frost is white.
    expect(screen.getByTestId("tab-bar-glass-rim")).toHaveStyle({ boxShadow: DOCK.light.rim });
    expect(screen.queryByTestId("tab-bar-glass-blur")).toBeNull();
    expect(toJSON()).toMatchSnapshot();
  });

  it("picks the blur under the frost on an iOS without Liquid Glass, solid white otherwise", () => {
    expect(dockMaterial({ liquid: true, ios: true, reduceTransparency: false })).toBe("liquid");
    expect(dockMaterial({ liquid: false, ios: true, reduceTransparency: false })).toBe("blur");
    expect(dockMaterial({ liquid: false, ios: false, reduceTransparency: false })).toBe("solid");
    expect(dockMaterial({ liquid: true, ios: true, reduceTransparency: true })).toBe("solid");
  });

  it("is opaque under Reduce Transparency, and follows the setting live (snapshot)", async () => {
    mockReduceTransparency(true);
    const { toJSON, unmount } = render(<FloatingTabBar {...props().p} />);
    // Let the mocked isReduceTransparencyEnabled() promise resolve and its setState render.
    await act(async () => {});
    expect(screen.queryByTestId("tab-bar-glass-liquid")).toBeNull();
    expect(toJSON()).toMatchSnapshot();
    act(() => listeners.forEach((cb) => cb(false)));
    expect(screen.getByTestId("tab-bar-glass-liquid")).toBeOnTheScreen();
    unmount();
    expect(remove).toHaveBeenCalled();
  });

  it("names its tabs and the mic, marks the current tab, and switches tabs", async () => {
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
  });

  it("fills the current tab's glyph in its ink and leaves the other an outline (board v88, round 58)", async () => {
    mockReduceTransparency(false);
    render(<FloatingTabBar {...props(0).p} />);
    await waitFor(() => expect(AccessibilityInfo.isReduceTransparencyEnabled).toHaveBeenCalled());
    const glyph = (id: string) =>
      within(screen.getByTestId(id)).UNSAFE_getAllByProps({ viewBox: "0 0 24 24" })[0].props;
    expect(glyph("tab-apps")).toMatchObject({ fill: DOCK.light.on, stroke: DOCK.light.on });
    expect(glyph("tab-notifications")).toMatchObject({ fill: "none", stroke: DOCK.light.icon });
    // No tile behind either tab (`.tb { background: none }`), and the outline in the board's secondary grey.
    expect(DOCK.light).toMatchObject({ button: "transparent", icon: "#6b6b73", on: "#0a0a0a" });
    expect(DOCK.dark).toMatchObject({ button: "transparent", icon: "#93939c", on: "#f4f4f5" });
  });

  // Apps always goes to Home's apps page (`poc.html` tab-apps, the founder's of 10 Nov).
  it("goes to Home's apps page from Home: the pager glides there, nothing is navigated", async () => {
    mockReduceTransparency(false);
    const home = props(0, { index: 0, routes: [{ name: "index" }] });
    render(<FloatingTabBar {...home.p} />);
    await waitFor(() => expect(AccessibilityInfo.isReduceTransparencyEnabled).toHaveBeenCalled());
    fireEvent(screen.getByRole("tab", { name: "Apps" }), "accessibilityAction", {
      nativeEvent: { actionName: "activate" },
    });
    expect(useHomeStore.getState().appsPage).toBe(true);
    expect(router.push).not.toHaveBeenCalled();
    expect(home.navigation.emit).not.toHaveBeenCalled();
    expect(home.navigation.navigate).not.toHaveBeenCalled();
  });

  it("goes to Home's apps page from an app's page: the stack pops back to Home", async () => {
    mockReduceTransparency(false);
    const app = props(0, { index: 1, routes: [{ name: "index" }, { name: "[slug]" }] });
    render(<FloatingTabBar {...app.p} />);
    await waitFor(() => expect(AccessibilityInfo.isReduceTransparencyEnabled).toHaveBeenCalled());
    fireEvent(screen.getByRole("tab", { name: "Apps" }), "accessibilityAction", {
      nativeEvent: { actionName: "activate" },
    });
    // The tab press the native stack answers by popping to its first screen.
    expect(app.navigation.emit).toHaveBeenCalledWith(expect.objectContaining({ type: "tabPress" }));
    expect(app.navigation.navigate).not.toHaveBeenCalled();
    expect(useHomeStore.getState().appsPage).toBe(true);
  });

  it("goes to Home's apps page from Notifications, not back to the app's page it left", async () => {
    mockReduceTransparency(false);
    const notif = props(1, { index: 1, routes: [{ name: "index" }, { name: "[slug]" }] });
    render(<FloatingTabBar {...notif.p} />);
    await waitFor(() => expect(AccessibilityInfo.isReduceTransparencyEnabled).toHaveBeenCalled());
    fireEvent(screen.getByRole("tab", { name: "Apps" }), "accessibilityAction", {
      nativeEvent: { actionName: "activate" },
    });
    expect(notif.navigation.navigate).toHaveBeenCalledWith("apps", undefined);
    expect(notif.navigation.dispatch).toHaveBeenCalledWith({ type: "POP_TO_TOP", target: "apps-stack" });
    expect(useHomeStore.getState().appsPage).toBe(true);
    expect(router.push).not.toHaveBeenCalled();
  });

  it("comes back from Notifications on Home with nothing to pop", async () => {
    mockReduceTransparency(false);
    const notif = props(1, { index: 0, routes: [{ name: "index" }] });
    render(<FloatingTabBar {...notif.p} />);
    await waitFor(() => expect(AccessibilityInfo.isReduceTransparencyEnabled).toHaveBeenCalled());
    fireEvent(screen.getByRole("tab", { name: "Apps" }), "accessibilityAction", {
      nativeEvent: { actionName: "activate" },
    });
    expect(notif.navigation.navigate).toHaveBeenCalledWith("apps", undefined);
    expect(notif.navigation.dispatch).not.toHaveBeenCalled();
  });

  // One look on every page, so switching tabs or pushing a page never changes the bar.
  it.each([
    ["Notifications", 1, "notifications", "apps"],
    ["Home and the Apps pages", 0, "apps", "notifications"],
  ] as const)("is a light pill of round buttons, the current tab's glyph in ink, on %s", async (_, index, on, off) => {
    mockReduceTransparency(false);
    render(<FloatingTabBar {...props(index).p} />);
    await waitFor(() => expect(AccessibilityInfo.isReduceTransparencyEnabled).toHaveBeenCalled());
    const glass = StyleSheet.flatten(screen.getByTestId("tab-bar-glass").props.style);
    // Fully round, lifted by Glass Surface's three soft shadows (round 70).
    expect(glass.borderRadius).toBe(TAB_BAR_HEIGHT / 2);
    expect(glass.boxShadow).toBe(DOCK_SHADOW);
    // No tile behind either tab (round 58); no dot under the current one.
    for (const name of [on, off]) {
      expect(StyleSheet.flatten(screen.getByTestId(`tab-${name}-face`).props.style)).toMatchObject({
        backgroundColor: DOCK.light.button,
        borderRadius: DOCK_TAB.height / 2,
      });
      expect(screen.queryByTestId(`tab-${name}-dot`)).toBeNull();
    }
    const stroke = (id: string) => screen.getByTestId(id).findAll((n) => n.props.stroke !== undefined)[0]?.props.stroke;
    expect(stroke(`tab-${on}-glyph`)).toBe(DOCK.light.on);
    expect(stroke(`tab-${off}-glyph`)).toBe(DOCK.light.icon);
  });

  it("is the dock of board v92: a 140 × 64 capsule of two tabs and, 12 to its right, a 64 pt round mic", async () => {
    mockReduceTransparency(false);
    render(<FloatingTabBar {...props().p} />);
    await waitFor(() => expect(AccessibilityInfo.isReduceTransparencyEnabled).toHaveBeenCalled());
    expect(TAB_BAR_WIDTH).toBe(216);
    expect(TAB_BAR_HEIGHT).toBe(64);
    expect(DOCK_PILL_WIDTH).toBe(140);
    expect(DOCK_GAP).toBe(12);
    expect(DOCK_TAB).toEqual({ width: 64, height: 52 });
    const bar = StyleSheet.flatten(screen.getByTestId("tab-bar").props.style);
    const pill = StyleSheet.flatten(screen.getByTestId("tab-bar-pill").props.style);
    const orb = StyleSheet.flatten(screen.getByTestId("tab-bar-orb").props.style);
    expect(bar).toMatchObject({ width: TAB_BAR_WIDTH, height: DOCK_HEIGHT, flexDirection: "row", gap: 12 });
    expect(pill).toMatchObject({ width: 140, height: TAB_BAR_HEIGHT });
    expect(screen.getByTestId("tab-bar-pill").props.accessibilityRole).toBe("tablist");
    // The mic: its own 64 pt round piece after the capsule.
    expect(orb).toMatchObject({ width: ORB_SIZE, height: ORB_SIZE });
    expect(ORB_SIZE).toBe(64);
    // Apps 6 in from the capsule's left, the bell 6 in from its right, both 64 × 52 and 6 down.
    const apps = StyleSheet.flatten(screen.getByTestId("tab-apps").props.style);
    const bell = StyleSheet.flatten(screen.getByTestId("tab-notifications").props.style);
    expect(apps).toMatchObject({ top: 6, left: 6, width: 64, height: 52 });
    expect(bell).toMatchObject({ top: 6, right: 6, width: 64, height: 52 });
    // The tabs are in the capsule, the mic is not.
    const inPill = within(screen.getByTestId("tab-bar-pill"));
    expect(inPill.getByTestId("tab-apps")).toBeOnTheScreen();
    expect(inPill.getByTestId("tab-notifications")).toBeOnTheScreen();
    expect(inPill.queryByTestId("tab-orb")).toBeNull();
  });

  it("is solid white under Reduce Transparency, rim kept", async () => {
    mockReduceTransparency(true);
    render(<FloatingTabBar {...props(0).p} />);
    await act(async () => {});
    expect(screen.queryByTestId("tab-bar-glass-liquid")).toBeNull();
    const glass = StyleSheet.flatten(screen.getByTestId("tab-bar-glass").props.style);
    expect(glass.backgroundColor).toBe(DOCK.light.solid);
    expect(DOCK.light.solid).toBe("#ffffff");
    expect(screen.getByTestId("tab-bar-glass-rim")).toHaveStyle({ boxShadow: DOCK.light.rim });
  });

  it("holds its tabs still while locked (recording), but not the mic", async () => {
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
    expect(useHomeStore.getState().appsPage).toBe(false);
    expect(screen.getByRole("button", { name: "Capture" })).toBeOnTheScreen();
  });

  it("shows a red dot on the bell while captures are Unsaved, and says how many", async () => {
    mockReduceTransparency(false);
    const { p } = props(0);
    const { rerender } = render(<FloatingTabBar {...p} unsaved={2} />);
    await waitFor(() => expect(AccessibilityInfo.isReduceTransparencyEnabled).toHaveBeenCalled());
    expect(screen.getByRole("tab", { name: "Notifications, 2 unsaved" })).toBeOnTheScreen();
    const dot = StyleSheet.flatten(screen.getByTestId("tab-notifications-unsaved").props.style);
    expect(dot).toMatchObject({ backgroundColor: DARK_INK.bad, borderColor: DOCK.light.ring });
    // 8 pt with a 2 pt ring, at the glyph's top right, in the glyph's own box.
    expect(dot).toMatchObject({ width: UNSAVED_DOT + 4, height: UNSAVED_DOT + 4, top: -1, right: -1 });
    const glyph = screen.getByTestId("tab-notifications-glyph");
    expect(screen.getByTestId("tab-notifications-unsaved").parent?.parent).toBe(glyph);
    rerender(<FloatingTabBar {...p} unsaved={0} />);
    expect(screen.queryByTestId("tab-notifications-unsaved")).toBeNull();
    expect(screen.getByRole("tab", { name: "Notifications" })).toBeOnTheScreen();
  });

  it("draws nothing at all while hidden: no pill, no orb, no fade", async () => {
    mockReduceTransparency(false);
    render(<FloatingTabBar {...props().p} hidden />);
    await act(async () => {});
    expect(screen.queryByTestId("tab-bar-dock")).toBeNull();
    expect(screen.queryByRole("button", { name: "Capture" })).toBeNull();
    expect(screen.queryByTestId("tab-bar-fade")).toBeNull();
  });

  it("knows when the Apps tab is on Home", () => {
    const route = (state?: { index: number; routes: { name: string }[] }) =>
      ({ key: "a", name: "apps", state }) as unknown as Parameters<typeof atHome>[0];
    expect(atHome(route())).toBe(true);
    expect(atHome(route({ index: 0, routes: [{ name: "index" }] }))).toBe(true);
    expect(atHome(route({ index: 0, routes: [{ name: "[slug]" }] }))).toBe(false);
    expect(atHome(route({ index: 1, routes: [{ name: "index" }, { name: "[slug]" }] }))).toBe(false);
    // A deep link's partial state, before the stack draws: its last screen is in front.
    expect(atHome(route({ routes: [{ name: "[slug]" }] } as never))).toBe(false);
    expect(atHome(route({ routes: [{ name: "index" }] } as never))).toBe(true);
  });

  // The opacity the glyph is drawn at (none: full).
  const opacity = (id: string) =>
    screen
      .getByTestId(id)
      .findAll((n) => StyleSheet.flatten(n.props.style)?.opacity !== undefined)
      .map((n) => StyleSheet.flatten(n.props.style).opacity)[0];

  it("fades the paper in behind the dock as strongly as it is told, letting touches through", async () => {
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
    expect(style.experimental_backgroundImage).toBe("linear-gradient(to bottom, rgba(4, 62, 205, 0) 0%, #043ecd 100%)");
  });

  it.each(["light", "dark"] as const)(
    "fades a list into the %s page from a little above the bar, letting touches through",
    (scheme) => {
      act(() => setAppearance(scheme));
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
      expect(style.experimental_backgroundImage).toBe(THEME[scheme].pageEdge);
      // It starts 24 pt above the bar's own inset (the dock up to its badge, its gap to the edge, breathing room), and a
      // list drawn with it pads its end by all of it, so the last row comes to rest clear of the fade.
      expect(bar).toBe(DOCK_HEIGHT + 16 + 8);
      expect(style.height).toBe(bar + 24);
      expect(list).toBe(style.height);
      act(() => setAppearance("system"));
    },
  );

  it.each(["light", "dark"] as const)(
    "fades the %s page in behind the dock, as strong as it is given, and has no button beside the pill",
    (scheme) => {
      act(() => setAppearance(scheme));
      mockReduceTransparency(false);
      const { rerender } = render(<FloatingTabBar {...props().p} />);
      expect(screen.queryByTestId("tab-bar-page-fade")).toBeNull();
      const shown = { get: () => 1, value: 1 } as unknown as SharedValue<number>;
      rerender(<FloatingTabBar {...props().p} pageFade={shown} />);
      const fade = screen.getByTestId("tab-bar-page-fade");
      expect(fade).toHaveStyle({
        position: "absolute",
        bottom: 0,
        height: DOCK_FADE,
        experimental_backgroundImage: THEME[scheme].dockFade,
      });
      expect(fade.props.pointerEvents).toBe("none");
      expect(screen.queryByTestId("tab-bar-side")).toBeNull();
      act(() => setAppearance("system"));
    },
  );

  it.each(["light", "dark"] as const)(
    "fades the Shelf's own %s page in behind the dock, never a white paper in dark",
    (scheme) => {
      act(() => setAppearance(scheme));
      mockReduceTransparency(false);
      const shown = { get: () => 1, value: 1 } as unknown as SharedValue<number>;
      // The Shelf is APPS_PAGE_LOOK, the last of APP_LOOKS, at full share.
      const looks = { get: () => [0, 0, 0, 1], value: [0, 0, 0, 1] } as unknown as SharedValue<number[]>;
      render(<FloatingTabBar {...props().p} fade={shown} looks={looks} />);
      expect(StyleSheet.flatten(screen.getByTestId("tab-bar-fade-3").props.style).experimental_backgroundImage).toBe(
        THEME[scheme].dockFade,
      );
      act(() => setAppearance("system"));
    },
  );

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
