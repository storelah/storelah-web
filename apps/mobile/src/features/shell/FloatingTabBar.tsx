// The app's navigation: one floating pill, Apps · orb · Notifications (04-DESIGN-SYSTEM.md, the one deviation from NativeTabs:
// the orb is an action, not a tab). One look on every page, Notifications' own: blurred glass in the dark chrome
// material on iOS, the dark ground's raised surface on Android and under Reduce Transparency, edged with the dark
// hairline. So switching tabs or pushing a page never changes the bar; the selected capsule just moves.
//
// While any of the person's captures is Unsaved (held, waiting on them, for any reason), the bell carries a small red
// dot at its top right, ringed in the bar's own dark so it reads on the glass, and its label says how many ("Notifications,
// 2 unsaved"). It goes by the count alone (useUnsavedCount): opening Notifications does not clear it, only settling the
// last one does.
import { BlurView } from "expo-blur";
import { router, type Tabs } from "expo-router";
import type { ComponentProps, ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LINKS } from "@/lib/links";
import { Icon, type IconName } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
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
};

const TABS: Record<string, { label: string; icon: IconName }> = {
  apps: { label: "Apps", icon: "apps" },
  notifications: { label: "Notifications", icon: "notifications" },
};

export const ORB_SIZE = 56;
/** The bell's red dot, and the ring of the bar's dark around it that keeps it apart from the glyph and the glass. */
export const UNSAVED_DOT = 8;
const UNSAVED_RING = 2;

/** The Notifications tab's spoken name: with the Unsaved count while there are any ("Notifications, 2 unsaved"). */
export const notificationsLabel = (unsaved: number) =>
  unsaved > 0 ? `${TABS.notifications.label}, ${unsaved} unsaved` : TABS.notifications.label;

export const TAB_BAR_HEIGHT = 64;
/** The Apps tab's stack is on its first screen, Home (app/(tabs)/apps/index.tsx), or has not drawn yet. */
export function atHome(route: TabBarProps["state"]["routes"][number]): boolean {
  const nested = route.state;
  if (!nested?.routes?.length) return true;
  // A partial state (a deep link, before the stack draws) has no index: its last screen is the one in front.
  const index = nested.index ?? nested.routes.length - 1;
  return index === 0 && nested.routes[0]?.name === "index";
}

// The pill floats this far above the home indicator, or above the screen edge when there is none.
export const dockBottom = (insetBottom: number) => Math.max(insetBottom, SPACE.sm + SPACE.xs);

/**
 * The bar floats over the tab screens, so nothing reserves its space. Every tab screen pads its scroll content and
 * scroll indicator by this much so the last row clears the pill (HIG: content is never obscured by bars).
 */
export function useFloatingTabBarInset() {
  return useFloatingTabBarHeight() + SPACE.sm;
}

/** From the screen's foot to the bar's top edge: the pill and the space under it. Home's band gaps end there. */
export function useFloatingTabBarHeight() {
  const { bottom } = useSafeAreaInsets();
  return TAB_BAR_HEIGHT + dockBottom(bottom);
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

export function FloatingTabBar({
  state,
  navigation,
  insets,
  hidden = false,
  orb,
  locked = false,
  unsaved = 0,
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
        style={styles.slot}
      >
        <View style={[styles.capsule, locked && styles.locked]}>
          {focused ? <View pointerEvents="none" testID={`tab-${name}-capsule`} style={styles.capsuleFill} /> : null}
          <View testID={`tab-${name}-glyph`}>
            <DarkInkProvider>
              <Icon name={icon} size={24} tone={focused ? "ink" : "ink2"} strokeWidth={weight} />
            </DarkInkProvider>
            {dot ? <View pointerEvents="none" testID="tab-notifications-unsaved" style={[styles.unsaved, focused && styles.unsavedOnCapsule]} /> : null}
          </View>
        </View>
      </PressableScale>
    );
  };

  return (
    <View pointerEvents="box-none" testID="tab-bar-dock" style={[styles.dock, { bottom: dockBottom(insets.bottom) }]}>
      <View accessibilityRole="tablist" testID="tab-bar" style={styles.pill}>
        {/* The glass (or, without it, the opaque pill) with its hairline edge, clipped to the pill on its own so the
              orb can swell past the bar's edge (×1.25 recording). */}
        <View pointerEvents="none" testID="tab-bar-glass" style={[styles.layer, styles.edge, !glass && styles.opaque]}>
          {glass ? (
            <BlurView
              testID="tab-bar-blur"
              intensity={60}
              tint="systemChromeMaterialDark"
              style={StyleSheet.absoluteFill}
            />
          ) : null}
        </View>
        {tab("apps")}
        <View style={styles.slot}>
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
  );
}

const styles = StyleSheet.create({
  dock: { position: "absolute", left: SPACE.sm + SPACE.xs, right: SPACE.sm + SPACE.xs, alignItems: "center" },
  pill: {
    width: "100%",
    maxWidth: 384,
    height: TAB_BAR_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: SPACE.md,
  },
  layer: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: RADII.pill,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  // The dark ground's hairline edge. Opaque, the pill takes the dark ground's raised surface: lighter than the ground,
  // as a dark interface's elevated layer is (HIG Dark Mode), so over a black list it never reads as a black strip.
  edge: { borderWidth: StyleSheet.hairlineWidth, borderColor: DARK_INK.line },
  opaque: { backgroundColor: DARK_INK.surface },
  edgeFade: { position: "absolute", left: 0, right: 0, bottom: 0, experimental_backgroundImage: HOME.edge },
  slot: { flex: 1, alignItems: "center", justifyContent: "center" },
  locked: { opacity: 0.4 },
  // At the bell's top right, over its edge: the dark band's red (the late badge's), ringed in the bar's dark (the
  // opaque pill's surface, close to the glass's tone), or in the selected capsule's grey when the tab is in front.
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
  unsavedOnCapsule: { borderColor: DARK_INK.surface2 },
  capsule: {
    width: 64,
    height: 48,
    borderRadius: RADII.pill,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  capsuleFill: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: RADII.pill,
    borderCurve: "continuous",
    backgroundColor: DARK_INK.surface2,
  },
});
