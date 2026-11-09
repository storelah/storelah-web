// The app's navigation: a compact floating dock, Apps · orb · Notifications (04-DESIGN-SYSTEM.md, the one deviation
// from NativeTabs: the orb is an action, not a tab). A short pill centred over the home indicator leaves the lists more
// height; the mic orb is its peak, larger than the tabs and raised past the pill's top edge, so it stays the thumb's
// first reach. The two tabs are bare glyphs either side of it, the current one white with a dot under it. One look on
// every page, Notifications' own: blurred glass in the dark chrome material on iOS, the dark ground's raised surface on
// Android and under Reduce Transparency, edged with the dark hairline. So switching tabs or pushing a page never
// changes the bar; only the dot moves. On Home the paper's blue fades in behind the dock (`fade`).
//
// Where it shows (`poc.html` render): Home, an app's page and Notifications, never a fixed app's Data (dockShows). The
// template and setup are pushed over the tabs, so they cover it.
//
// While any of the person's captures is Unsaved (held, waiting on them, for any reason), the bell carries a small red
// dot at its top right, ringed in the bar's own dark so it reads on the glass, and its label says how many ("Notifications,
// 2 unsaved"). The dot is never dimmed with an idle glyph. It goes by the count alone (useUnsavedCount): opening
// Notifications does not clear it, only settling the last one does.
//
// Behind the dock the page's ground fades in, so the last rows run under it without a hard edge: Home's paper
// (`fade`), a light page's white (`pageFade`).
import { BlurView } from "expo-blur";
import type { Tabs } from "expo-router";
import { useState, type ComponentProps, type ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";
import Animated, { useAnimatedReaction, useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";

import { Icon, type IconName } from "@/ui/Icon";
import { MIN_TARGET, PressableScale } from "@/ui/Pressable";
import { APP_LOOKS, DARK_INK, DarkInkProvider, HOME, PAGE_DOCK_FADE, RADII, SPACE, type AppLook } from "@/ui/tokens";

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
   * Which app's paper that is, a share of each look of APP_LOOKS (features/shell/home-looks.ts): Expenses' blue going
   * to To-do's orange as Home moves between them. Left out, Expenses' blue.
   */
  looks?: SharedValue<number[]>;
  /** How strongly a light page's white fades in behind the dock, 0..1 (a page pushed over Home); left out, none. */
  pageFade?: SharedValue<number>;
};

const TABS: Record<string, { label: string; icon: IconName }> = {
  apps: { label: "Apps", icon: "apps" },
  notifications: { label: "Notifications", icon: "notifications" },
};

/** The pill: short and narrow, centred. */
export const TAB_BAR_HEIGHT = 52;
export const TAB_BAR_WIDTH = 216;
/** The mic orb, centred on the pill and raised so its top is ORB_RISE over the pill's top edge. */
export const ORB_SIZE = 56;
export const ORB_RISE = 12;
/** The "Aa" badge on the orb's top-right edge: its centre on the orb's rim at 45°, so it stands BADGE_RISE over it. */
export const ORB_BADGE = 26;
export const BADGE_INSET = (ORB_SIZE / 2) * (1 - Math.SQRT1_2) - ORB_BADGE / 2;
const BADGE_RISE = -BADGE_INSET;
/** The dock from the pill's foot to the badge's top: what it covers of the screen above its gap to the edge. */
export const DOCK_HEIGHT = Math.ceil(TAB_BAR_HEIGHT + ORB_RISE + BADGE_RISE);
/** Each tab's glyph centre stands this far from the orb's edge. */
const TAB_GAP = 40;
/** The ground behind the dock: over this much of the screen's foot. */
export const DOCK_FADE = 80;
/** The bell's red dot, and the ring of the bar's dark around it that keeps it apart from the glyph and the glass. */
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
 * scroll indicator by this much so the last row clears the orb and its badge (HIG: content is never obscured by bars).
 */
export function useFloatingTabBarInset() {
  return useFloatingTabBarHeight() + SPACE.sm;
}

/** From the screen's foot to the dock's top: its gap to the edge, the pill, and the orb and badge over it. */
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
export function TabBarEdge() {
  const height = useTabBarEdgeInset();
  return <View pointerEvents="none" testID="tab-bar-edge" style={[styles.edgeFade, { height }]} />;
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
      style={[
        styles.fade,
        light && styles.lightFade,
        look && at > 0 ? { experimental_backgroundImage: paperFade(look) } : null,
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
  const glass = Platform.OS === "ios" && !reduceTransparency;
  if (hidden) return null;

  const tab = (name: string) => {
    const index = state.routes.findIndex((r) => r.name === name);
    const route = state.routes[index];
    if (!route) return null;
    const focused = state.index === index;
    const { label, icon } = TABS[name];
    const onPress = () => {
      // Apps (poc.html tab-apps): on Home, nothing; on an app's page, the stack pops back to Home, as any tab's does;
      // from Notifications, back to the Apps tab where it was.
      if (focused && name === "apps" && atHome(route)) return;
      const event = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
      if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
    };
    const weight = focused ? 2 : 1.7;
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
        <View style={[styles.tabFace, locked && styles.locked]}>
          {/* The glyph's own box, so a mark on its corner can sit on it (the bell's). */}
          <View testID={`tab-${name}-glyph`}>
            <View style={!focused && styles.idle}>
              <DarkInkProvider>
                <Icon name={icon} size={22} tone="ink" strokeWidth={weight} />
              </DarkInkProvider>
            </View>
            {/* Outside the idle dim: the dot keeps its full red on a tab that is not in front. */}
            {dot ? <View pointerEvents="none" testID="tab-notifications-unsaved" style={styles.unsaved} /> : null}
          </View>
          {focused ? <View pointerEvents="none" testID={`tab-${name}-dot`} style={styles.dot} /> : null}
        </View>
      </PressableScale>
    );
  };

  return (
    <>
      {pageFade ? <DockFade shown={pageFade} light /> : null}
      {fade ? <PaperFades fade={fade} looks={looks} /> : null}
      <View pointerEvents="box-none" testID="tab-bar-dock" style={[styles.dock, { bottom: dockBottom(insets.bottom) }]}>
        {/* The dock's whole height, so the raised orb and its badge are inside it and take their touches. */}
        <View pointerEvents="box-none" accessibilityRole="tablist" testID="tab-bar" style={styles.bar}>
          {/* The glass (or, without it, the opaque pill) with its hairline edge, clipped to the pill on its own so the
              orb can stand over its edge and swell past it (×1.25 recording). */}
          <View pointerEvents="none" testID="tab-bar-glass" style={[styles.pill, styles.edge, !glass && styles.opaque]}>
            {glass ? (
              <BlurView
                testID="tab-bar-blur"
                intensity={60}
                tint="systemChromeMaterialDark"
                style={StyleSheet.absoluteFill}
              />
            ) : null}
            {glass ? <View testID="tab-bar-tint" style={[StyleSheet.absoluteFill, styles.tint]} /> : null}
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

/** Where the pill's top edge sits in the dock. */
const PILL_TOP = DOCK_HEIGHT - TAB_BAR_HEIGHT;
/** A tab's target from the pill's side: its glyph centre TAB_GAP from the orb's edge. */
const TAB_SIDE = (TAB_BAR_WIDTH - ORB_SIZE) / 2 - TAB_GAP - MIN_TARGET / 2;

const styles = StyleSheet.create({
  dock: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  bar: { width: TAB_BAR_WIDTH, height: DOCK_HEIGHT },
  pill: {
    position: "absolute",
    top: PILL_TOP,
    left: 0,
    right: 0,
    height: TAB_BAR_HEIGHT,
    borderRadius: RADII.pill,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  // The dark ground's hairline edge. Opaque, the pill takes the dark ground's raised surface: lighter than the ground,
  // as a dark interface's elevated layer is (HIG Dark Mode), so over a black list it never reads as a black strip.
  edge: { borderWidth: StyleSheet.hairlineWidth, borderColor: DARK_INK.line },
  opaque: { backgroundColor: DARK_INK.surface },
  tint: { backgroundColor: HOME.dockTint },
  edgeFade: { position: "absolute", left: 0, right: 0, bottom: 0, experimental_backgroundImage: HOME.edge },
  // At the bell's top right, over its edge: the dark band's red (the late badge's), ringed in the bar's dark (the
  // opaque pill's surface, close to the glass's tone).
  unsaved: {
    position: "absolute",
    top: -UNSAVED_RING / 2,
    right: -UNSAVED_RING / 2,
    width: UNSAVED_DOT + UNSAVED_RING * 2,
    height: UNSAVED_DOT + UNSAVED_RING * 2,
    borderRadius: RADII.pill,
    borderWidth: UNSAVED_RING,
    borderColor: DARK_INK.surface,
    backgroundColor: DARK_INK.bad,
  },
  fade: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: DOCK_FADE,
    experimental_backgroundImage: HOME.dockFade,
  },
  lightFade: { experimental_backgroundImage: PAGE_DOCK_FADE },
  // Its top ORB_RISE over the pill's, its centre 16 pt under it: the triangle's peak, higher than the two tabs.
  orb: {
    position: "absolute",
    top: PILL_TOP - ORB_RISE,
    left: (TAB_BAR_WIDTH - ORB_SIZE) / 2,
    width: ORB_SIZE,
    height: ORB_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
  tab: {
    position: "absolute",
    top: PILL_TOP + (TAB_BAR_HEIGHT - MIN_TARGET) / 2,
    width: MIN_TARGET,
    height: MIN_TARGET,
  },
  left: { left: TAB_SIDE },
  right: { right: TAB_SIDE },
  tabFace: { flex: 1, alignItems: "center", justifyContent: "center", gap: 3 },
  idle: { opacity: 0.6 },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: HOME.dockDot },
  locked: { opacity: 0.4 },
});
