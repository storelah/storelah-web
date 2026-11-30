// The app's navigation: a compact floating dock, Apps · mic · Notifications (04-DESIGN-SYSTEM.md, the one deviation
// from NativeTabs: the mic is an action, not a tab), as board v88 draws it (.dbar, rounds 54 and 58): a light glass pill
// 188 × 64 with 24 pt corners, centred over the home indicator, holding three 52 pt buttons, Apps on the left, the bell
// on the right, and the brand blue mic between them (features/capture/Dock.tsx draws it; StaticOrb before the dock is
// there). The two tabs sit on the pill with no tile: 24 pt glyphs with a 1.5 pt line, the one in front filled in ink,
// the other a grey outline; no dot under it. Blurred glass on iOS, its own
// solid grey on Android and under Reduce Transparency, edged with a hairline and lifted by a soft shadow. One look on
// every page, so switching tabs or pushing a page never changes the bar; it takes the dark look with the system's
// (useSchemed, DOCK). On Home the paper's colour fades in behind the dock (`fade`).
//
// Where it shows (`poc.html` render): Home, an app's page and Notifications, never a fixed app's Data (dockShows). The
// template and setup are pushed over the tabs, so they cover it.
//
// Apps always goes to Home's apps page (`poc.html` tab-apps, the founder's of 10 Nov): on Home the pager glides there;
// from an app's page the stack pops back to Home; from Notifications the Apps tab comes back on Home, not where it was.
//
// While any of the person's captures is Unsaved (held, waiting on them, for any reason), the bell carries a small red
// dot at its top right, ringed in the pill's grey so it reads on the button, and its label says how many
// ("Notifications, 2 unsaved"). It goes by the count alone (useUnsavedCount): opening Notifications does not clear it,
// only settling the last one does.
//
// Behind the dock the page's ground fades in, so the last rows run under it without a hard edge: Home's paper
// (`fade`), a light page's white (`pageFade`).
import { BlurView } from "expo-blur";
import type { Tabs } from "expo-router";
import { useState, type ComponentProps, type ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";
import Animated, { useAnimatedReaction, useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path, Rect } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";

import { useHomeStore } from "@/store/home";
import { iconStroke } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import {
  APP_LOOKS,
  DARK_INK,
  DOCK,
  DOCK_SHADOW,
  HOME,
  PAGE_DOCK_FADE,
  PAGE_EDGE,
  RADII,
  SPACE,
  useSchemed,
  type AppLook,
} from "@/ui/tokens";

import { StaticOrb } from "./StaticOrb";
import { useReduceTransparency } from "./useReduceTransparency";

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>["tabBar"]>>[0];

export type FloatingTabBarProps = TabBarProps & {
  /** Steps aside while a build chat owns the bottom of the screen. */
  hidden?: boolean;
  /** The capture dock's orb (features/capture/Dock.tsx); without it the slot shows the inert orb. */
  orb?: ReactNode;
  /** The tabs hold still and step back (while recording, so the page behind the veil never changes); the orb stays. */
  locked?: boolean;
  /** How many captures are Unsaved, waiting on the person: above zero, the bell shows a red dot. */
  unsaved?: number;
  /** How strongly the paper's blue fades in behind the dock, 0..1 (Home's share of the screen); left out, none. */
  fade?: SharedValue<number>;
  /**
   * Which app's paper that is, a share of each look of APP_LOOKS (features/shell/home-looks.ts): Expenses' cyan going
   * to To-do's orange as Home moves between them. Left out, the default blue.
   */
  looks?: SharedValue<number[]>;
  /** How strongly a light page's white fades in behind the dock, 0..1 (a page pushed over Home); left out, none. */
  pageFade?: SharedValue<number>;
};

const TABS: Record<string, { label: string }> = {
  apps: { label: "Apps" },
  notifications: { label: "Notifications" },
};

/** The pill (`poc.html` .dbar): 188 × 64, centred. */
export const TAB_BAR_HEIGHT = 64;
/** The pill's corners (board round 54: `.dpill { border-radius: 24px }`, still so in v88). */
export const DOCK_RADIUS = 24;
export const TAB_BAR_WIDTH = 188;
/** Its three round buttons, Apps, the mic and the bell, each this wide, DOCK_PAD in from the pill's edge and apart. */
export const DOCK_BUTTON = 52;
export const DOCK_PAD = 6;
/** The mic: the middle button. */
export const ORB_SIZE = DOCK_BUTTON;
/** The dock's whole height: nothing stands over the pill any more. */
export const DOCK_HEIGHT = TAB_BAR_HEIGHT;
/** The ground behind the dock: over this much of the screen's foot. */
export const DOCK_FADE = 80;
/** The bell's red dot, and the ring of the pill's grey around it that keeps it apart from the glyph and the button. */
export const UNSAVED_DOT = 8;
const UNSAVED_RING = 2;

/** The Notifications tab's spoken name: with the Unsaved count while there are any ("Notifications, 2 unsaved"). */
export const notificationsLabel = (unsaved: number) =>
  unsaved > 0 ? `${TABS.notifications.label}, ${unsaved} unsaved` : TABS.notifications.label;

/** The Apps tab's stack is on its first screen, Home (app/(tabs)/apps/index.tsx), or has not drawn yet. */
export function atHome(route: TabBarProps["state"]["routes"][number]): boolean {
  const nested = route.state;
  if (!nested?.routes?.length) return true;
  // A partial state (a deep link, before the stack draws) has no index: its last screen is the one in front.
  const index = nested.index ?? nested.routes.length - 1;
  return index === 0 && nested.routes[0]?.name === "index";
}

/** The slug of the app whose Data is in front of the Apps tab's stack, or null. */
export function dataInFront(route: TabBarProps["state"]["routes"][number] | undefined): string | null {
  const nested = route?.state;
  if (!nested?.routes?.length) return null;
  const top = nested.routes[nested.index ?? nested.routes.length - 1];
  const params = top?.params as { view?: unknown; slug?: unknown } | undefined;
  return top?.name === "[slug]" && params?.view === "data"
    ? typeof params.slug === "string"
      ? params.slug
      : ""
    : null;
}

/**
 * The bar stays off a fixed app's Data, which draws its own bottom bar. An app without a fixed layout keeps it there,
 * with the mic and both tabs. `fixed` says whether an app (by slug) has a fixed layout.
 */
export function dockShows(
  route: TabBarProps["state"]["routes"][number] | undefined,
  fixed: (slug: string) => boolean,
): boolean {
  const slug = dataInFront(route);
  return slug === null || !fixed(slug);
}

// The pill's foot sits SPACE.sm over the home indicator (whose top is about SPACE.sm over the screen's edge), inside
// the safe area; without one, SPACE.sm + SPACE.xs over the screen's edge.
export const dockBottom = (insetBottom: number) => (insetBottom > 0 ? SPACE.sm * 2 : SPACE.sm + SPACE.xs);

/**
 * The bar floats over the tab screens, so nothing reserves its space. Every tab screen pads its scroll content and
 * scroll indicator by this much so the last row clears the dock (HIG: content is never obscured by bars).
 */
export function useFloatingTabBarInset() {
  return useFloatingTabBarHeight() + SPACE.sm;
}

/** From the screen's foot to the dock's top: its gap to the edge and the pill. */
export function useFloatingTabBarHeight() {
  const { bottom } = useSafeAreaInsets();
  return DOCK_HEIGHT + dockBottom(bottom);
}

/** How far above the bar's inset the rows of a list drawn with TabBarEdge begin to fade. */
const EDGE_LEAD = SPACE.lg;

/**
 * The bottom inset of a list drawn with TabBarEdge: the bar's, plus the fade above it, so the last row comes to rest
 * clear of both and nothing at rest is dimmed.
 */
export function useTabBarEdgeInset() {
  return useFloatingTabBarInset() + EDGE_LEAD;
}

/**
 * The bottom scroll edge of a list on the band's black that runs under the bar (Notifications): the rows fade into the
 * black as they come down to the bar and are gone below it, instead of running crisp up to its glass and on to the
 * screen's edge (HIG Liquid Glass: content fades where it meets a bar, never collides with it). The list pads its end
 * by useTabBarEdgeInset. The screen draws the edge over its list, so the recording veil covers it with the page;
 * touches pass through to the rows.
 */
export function TabBarEdge({ light = false }: { light?: boolean }) {
  const height = useTabBarEdgeInset();
  return (
    <View
      pointerEvents="none"
      testID="tab-bar-edge"
      style={[styles.edgeFade, { height }, light ? { experimental_backgroundImage: PAGE_EDGE } : null]}
    />
  );
}

/** The page's ground behind the dock, as strong as `shown`: the rows run under it without a hard edge. */
function DockFade({
  shown,
  light = false,
  look,
  share,
}: {
  shown: SharedValue<number>;
  light?: boolean;
  /** The paper this fade is in, as `share` of it shows (one of the looks Home's receipt passes through). */
  look?: AppLook;
  share?: SharedValue<number[]>;
}) {
  const at = look ? APP_LOOKS.indexOf(look) : -1;
  const style = useAnimatedStyle(() => ({ opacity: shown.get() * (share && at >= 0 ? (share.get()[at] ?? 0) : 1) }));
  return (
    <Animated.View
      pointerEvents="none"
      testID={light ? "tab-bar-page-fade" : at > 0 ? `tab-bar-fade-${at}` : "tab-bar-fade"}
      // Its one image: the look's paper, else the page's white, else the default paper.
      style={[
        styles.fade,
        { experimental_backgroundImage: light ? PAGE_DOCK_FADE : look ? paperFade(look) : HOME.dockFade },
        style,
      ]}
    />
  );
}

/**
 * Home's papers behind the dock, there only while Home has some of the screen. Under a page in front they're gone, not
 * just see-through: after a sign-in by link, a paper's view could keep an opacity its style no longer gave it (the
 * page's dock showed Expenses' blue while every value behind it said none), and a view that isn't there can't.
 */
function PaperFades({ fade, looks }: { fade: SharedValue<number>; looks?: SharedValue<number[]> }) {
  const [shown, setShown] = useState(() => fade.get() > 0);
  useAnimatedReaction(
    () => fade.get() > 0,
    (now, was) => {
      if (now !== was) scheduleOnRN(setShown, now);
    },
  );
  if (!shown) return null;
  return looks ? (
    <>
      {APP_LOOKS.map((look) => (
        <DockFade key={look.paper} shown={fade} look={look} share={looks} />
      ))}
    </>
  ) : (
    <DockFade shown={fade} />
  );
}

/** A look's paper faded in behind the dock: clear at its top, the paper at its foot. */
const paperFade = (look: AppLook) => `linear-gradient(to bottom, ${look.paperClear} 0%, ${look.paper} 100%)`;

/** A route's nested stack has no screen over its first (Home), or has not said yet. */
const stackKey = (route: TabBarProps["state"]["routes"][number]): string | undefined =>
  (route.state as { key?: string } | undefined)?.key;

/**
 * The tabs' glyphs, the prototype's own (`poc.html` #tab-apps, #tab-notif): four rounded squares, and the bell. The tab
 * in front is filled in its ink, the other an outline (board v88, round 58: `.tb.on svg rect, .tb.on svg path { fill:
 * currentColor }`), as iOS draws a selected tab.
 */
function DockGlyph({ name, color, filled }: { name: string; color: string; filled: boolean }) {
  const fill = filled ? color : "none";
  if (name === "apps") {
    return (
      <Svg
        width={24}
        height={24}
        viewBox="0 0 24 24"
        fill={fill}
        stroke={color}
        strokeWidth={iconStroke(24)}
        strokeLinejoin="round"
      >
        <Rect x={3} y={3} width={7.5} height={7.5} rx={2.4} />
        <Rect x={13.5} y={3} width={7.5} height={7.5} rx={2.4} />
        <Rect x={3} y={13.5} width={7.5} height={7.5} rx={2.4} />
        <Rect x={13.5} y={13.5} width={7.5} height={7.5} rx={2.4} />
      </Svg>
    );
  }
  return (
    <Svg
      width={24}
      height={24}
      viewBox="0 0 24 24"
      fill={fill}
      stroke={color}
      strokeWidth={iconStroke(24)}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Path d="M15.5 18a3.5 3.5 0 0 1-7 0" />
      <Path d="M19.23 18H4.77A1.77 1.77 0 0 1 3.52 14.98l.6-.6A3.35 3.35 0 0 0 5 12.26V9.5a7 7 0 0 1 14 0v2.76c0 .8.32 1.56.88 2.12l.6.6A1.77 1.77 0 0 1 19.23 18Z" />
    </Svg>
  );
}

export function FloatingTabBar({
  state,
  navigation,
  insets,
  hidden = false,
  orb,
  locked = false,
  unsaved = 0,
  fade,
  looks,
  pageFade,
}: FloatingTabBarProps) {
  const reduceTransparency = useReduceTransparency();
  const look = useSchemed(DOCK);
  const glass = Platform.OS === "ios" && !reduceTransparency;
  if (hidden) return null;

  const tab = (name: string) => {
    const index = state.routes.findIndex((r) => r.name === name);
    const route = state.routes[index];
    if (!route) return null;
    const focused = state.index === index;
    const { label } = TABS[name];
    const onPress = () => {
      if (name !== "apps") {
        const event = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
        if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
        return;
      }
      // Apps (`poc.html` tab-apps): Home's apps page, from anywhere. Home's pager goes to it (and glides there when Home
      // is in front); an app's page pops back to Home, as any tab's does when pressed again; from Notifications the
      // Apps tab comes back with its stack popped to Home.
      useHomeStore.getState().selectAppsPage();
      if (focused) {
        if (!atHome(route)) navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
        return;
      }
      navigation.navigate(route.name, route.params);
      const stack = stackKey(route);
      if (stack && !atHome(route)) navigation.dispatch({ type: "POP_TO_TOP", target: stack });
    };
    const dot = name === "notifications" && unsaved > 0;
    return (
      <PressableScale
        key={route.key}
        onPress={onPress}
        disabled={locked}
        accessibilityRole="tab"
        accessibilityLabel={name === "notifications" ? notificationsLabel(unsaved) : label}
        accessibilityState={{ selected: focused }}
        testID={`tab-${name}`}
        style={[styles.tab, name === "apps" ? styles.left : styles.right]}
      >
        <View
          testID={`tab-${name}-face`}
          style={[styles.tabFace, { backgroundColor: look.button }, locked && styles.locked]}
        >
          {/* The glyph's own box, so a mark on its corner can sit on it (the bell's). */}
          <View testID={`tab-${name}-glyph`}>
            <DockGlyph name={name} color={focused ? look.on : look.icon} filled={focused} />
            {dot ? (
              <View
                pointerEvents="none"
                testID="tab-notifications-unsaved"
                style={[styles.unsaved, { borderColor: look.ring }]}
              />
            ) : null}
          </View>
        </View>
      </PressableScale>
    );
  };

  return (
    <>
      {pageFade ? <DockFade shown={pageFade} light /> : null}
      {fade ? <PaperFades fade={fade} looks={looks} /> : null}
      <View pointerEvents="box-none" testID="tab-bar-dock" style={[styles.dock, { bottom: dockBottom(insets.bottom) }]}>
        <View pointerEvents="box-none" accessibilityRole="tablist" testID="tab-bar" style={styles.bar}>
          {/* The pill: its lift and hairline edge outside, the glass (or, without it, its solid grey) clipped inside. */}
          <View
            pointerEvents="none"
            testID="tab-bar-glass"
            style={[styles.pill, { borderColor: look.edge }, !glass && { backgroundColor: look.solid }]}
          >
            {glass ? (
              <View style={styles.clip}>
                <BlurView testID="tab-bar-blur" intensity={40} tint={look.blur} style={StyleSheet.absoluteFill} />
                <View testID="tab-bar-tint" style={[StyleSheet.absoluteFill, { backgroundColor: look.pill }]} />
              </View>
            ) : null}
          </View>
          {tab("apps")}
          <View pointerEvents="box-none" testID="tab-bar-orb" style={styles.orb}>
            {orb ?? (
              <PressableScale
                onPress={() => {}}
                disabled
                accessibilityRole="button"
                accessibilityLabel="Capture"
                testID="tab-orb"
              >
                <StaticOrb size={ORB_SIZE} />
              </PressableScale>
            )}
          </View>
          {tab("notifications")}
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  dock: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  bar: { width: TAB_BAR_WIDTH, height: DOCK_HEIGHT },
  pill: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: TAB_BAR_HEIGHT,
    borderRadius: DOCK_RADIUS,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    boxShadow: DOCK_SHADOW,
  },
  clip: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: DOCK_RADIUS,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  edgeFade: { position: "absolute", left: 0, right: 0, bottom: 0, experimental_backgroundImage: HOME.edge },
  // At the bell's top right, over its edge: the red of a late badge, ringed in the pill's grey.
  unsaved: {
    position: "absolute",
    top: -UNSAVED_RING / 2,
    right: -UNSAVED_RING / 2,
    width: UNSAVED_DOT + UNSAVED_RING * 2,
    height: UNSAVED_DOT + UNSAVED_RING * 2,
    borderRadius: RADII.pill,
    borderWidth: UNSAVED_RING,
    backgroundColor: DARK_INK.bad,
  },
  fade: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: DOCK_FADE,
  },
  // The middle button (`poc.html` .orb: top 6, left 68).
  orb: {
    position: "absolute",
    top: DOCK_PAD,
    left: (TAB_BAR_WIDTH - ORB_SIZE) / 2,
    width: ORB_SIZE,
    height: ORB_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
  // Apps and the bell (`poc.html` .tb: 52 pt round, 6 in from the pill's edges).
  tab: {
    position: "absolute",
    top: DOCK_PAD,
    width: DOCK_BUTTON,
    height: DOCK_BUTTON,
  },
  left: { left: DOCK_PAD },
  right: { right: DOCK_PAD },
  tabFace: { flex: 1, borderRadius: DOCK_BUTTON / 2, alignItems: "center", justifyContent: "center" },
  locked: { opacity: 0.4 },
});
