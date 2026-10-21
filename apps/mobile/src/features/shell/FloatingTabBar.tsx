// The app's navigation: a compact floating dock, Apps · orb · Notifications (04-DESIGN-SYSTEM.md, the one deviation
// from NativeTabs: the orb is an action, not a tab). A short pill centred over the home indicator leaves the lists more
// height; the mic orb is its peak, larger than the tabs and raised past the pill's top edge, so it stays the thumb's
// first reach. The two tabs are bare glyphs either side of it, the current one white with a dot under it. One look on
// every page, Notifications' own: blurred glass in the dark chrome material on iOS, the dark ground's raised surface on
// Android and under Reduce Transparency, edged with the dark hairline. So switching tabs or pushing a page never
// changes the bar; only the dot moves. On Home the band's black fades in behind the dock (`fade`).
//
// While any of the person's captures is Unsaved (held, waiting on them, for any reason), the bell carries a small red
// dot at its top right, ringed in the bar's own dark so it reads on the glass, and its label says how many ("Notifications,
// 2 unsaved"). The dot is never dimmed with an idle glyph. It goes by the count alone (useUnsavedCount): opening
// Notifications does not clear it, only settling the last one does.
//
// While an app page is open a round button of the same glass floats beside the pill (`side`, DockSideButton: the app
// page's Data view), on its right, SIDE_GAP from it and centred on it. Right on every phone: on a 375 pt screen the
// pill leaves 79.5 pt each side, room for the 52 pt button and its 12 pt gap with 15.5 pt to the edge, and the bell
// and the orb's badge are inside the pill, so nothing meets it.
import { BlurView } from "expo-blur";
import { router, type Tabs } from "expo-router";
import type { ComponentProps, ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LINKS } from "@/lib/links";
import { Icon, type IconName } from "@/ui/Icon";
import { MIN_TARGET, PressableScale } from "@/ui/Pressable";
import { DARK_INK, DarkInkProvider, HOME, RADII, SPACE } from "@/ui/tokens";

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
  /** How strongly the band's black fades in behind the dock, 0..1 (Home's share of the screen); left out, none. */
  fade?: SharedValue<number>;
  /** A round button beside the pill, on its right (an app page's Data button, DockSideButton). */
  side?: ReactNode;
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
/** The band's black behind the dock: over this much of the screen's foot. */
export const DOCK_FADE = 80;
/** The bell's red dot, and the ring of the bar's dark around it that keeps it apart from the glyph and the glass. */
export const UNSAVED_DOT = 8;
const UNSAVED_RING = 2;
/** A button beside the pill: round, as tall as the pill, this far from its right end. */
export const SIDE_SIZE = TAB_BAR_HEIGHT;
export const SIDE_GAP = 12;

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

/** The band's black behind the dock, as strong as `shown`: Home's rows run under it without a hard edge. */
function DockFade({ shown }: { shown: SharedValue<number> }) {
  const style = useAnimatedStyle(() => ({ opacity: shown.get() }));
  return <Animated.View pointerEvents="none" testID="tab-bar-fade" style={[styles.fade, style]} />;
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
  side,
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
      // Apps on Home: its grid. (Again on the grid or an app, the stack pops back to Home, as any tab's does.)
      if (focused && name === "apps" && atHome(route)) {
        router.push(LINKS.appsGrid);
        return;
      }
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
        accessibilityHint={focused && name === "apps" && atHome(route) ? "Shows all apps" : undefined}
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
      {fade ? <DockFade shown={fade} /> : null}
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
        {side ? (
          <View pointerEvents="box-none" testID="tab-bar-side" style={styles.side}>
            {side}
          </View>
        ) : null}
      </View>
    </>
  );
}

/**
 * A round button beside the dock's pill, in the pill's own look: the dark chrome glass on iOS, the dark ground's raised
 * surface on Android and under Reduce Transparency, edged with the dark hairline. Its glyph is the tabs' (22 pt, white);
 * `active` dims nothing and puts the tabs' white dot under it, as the tab in front has.
 */
export function DockSideButton({
  icon,
  label,
  hint,
  active,
  locked = false,
  onPress,
  testID,
}: {
  icon: IconName;
  label: string;
  hint?: string;
  active: boolean;
  /** Holds still and steps back (while recording), as the tabs do. */
  locked?: boolean;
  onPress: () => void;
  testID?: string;
}) {
  const reduceTransparency = useReduceTransparency();
  const glass = Platform.OS === "ios" && !reduceTransparency;
  return (
    <PressableScale
      onPress={onPress}
      disabled={locked}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ selected: active, disabled: locked }}
      testID={testID}
      style={styles.sideButton}
    >
      <View pointerEvents="none" style={[styles.sideGlass, styles.edge, !glass && styles.opaque]}>
        {glass ? (
          <BlurView intensity={60} tint="systemChromeMaterialDark" style={StyleSheet.absoluteFill} />
        ) : null}
        {glass ? <View style={[StyleSheet.absoluteFill, styles.tint]} /> : null}
      </View>
      <View style={[styles.tabFace, locked && styles.locked]}>
        <View style={!active && styles.idle}>
          <DarkInkProvider>
            <Icon name={icon} size={22} tone="ink" strokeWidth={active ? 2 : 1.7} />
          </DarkInkProvider>
        </View>
        {active ? <View pointerEvents="none" testID={testID ? `${testID}-dot` : undefined} style={styles.dot} /> : null}
      </View>
    </PressableScale>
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
  // Beside the pill on its right: half the pill and the gap right of the screen's centre, level with the pill.
  side: {
    position: "absolute",
    top: PILL_TOP,
    left: "50%",
    marginLeft: TAB_BAR_WIDTH / 2 + SIDE_GAP,
    width: SIDE_SIZE,
    height: SIDE_SIZE,
  },
  sideButton: { width: SIDE_SIZE, height: SIDE_SIZE },
  sideGlass: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: RADII.pill, overflow: "hidden" },
  left: { left: TAB_SIDE },
  right: { right: TAB_SIDE },
  tabFace: { flex: 1, alignItems: "center", justifyContent: "center", gap: 3 },
  idle: { opacity: 0.6 },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: DARK_INK.ink },
  locked: { opacity: 0.4 },
});
