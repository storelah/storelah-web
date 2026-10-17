// The app's navigation: one floating pill, Apps · orb · Notifications (04-DESIGN-SYSTEM.md, the one deviation from NativeTabs:
// the orb is an action, not a tab). Blurred glass on iOS, in the light chrome material or, over Notifications' black,
// the dark one; opaque on Android and under Reduce Transparency. On Home's band it has no pill of its own. Tab
// switches never animate, so the selected capsule just moves.
import { BlurView } from "expo-blur";
import { router, type Tabs } from "expo-router";
import type { ComponentProps, ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LINKS } from "@/lib/links";
import { Icon, type IconName } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { COLORS, DARK_INK, DarkInkProvider, HOME, RADII, SPACE } from "@/ui/tokens";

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
  /**
   * The ground under the bar. "light": the light pages, under the light chrome material. "dark": a dark page whose
   * list scrolls under the bar (Notifications): the same pill in the dark chrome material, as its header is, edged
   * with the dark ground's hairline, so rows pass under glass. "band": Home's dark band, which holds still under the
   * bar: no pill of its own, white and grey glyphs straight on the band. (A bare pill over a scrolling list would be
   * an invisible black strip cutting the rows.)
   */
  tone?: "light" | "dark" | "band";
};

const TABS: Record<string, { label: string; icon: IconName }> = {
  apps: { label: "Apps", icon: "apps" },
  notifications: { label: "Notifications", icon: "notifications" },
};

export const ORB_SIZE = 56;
export const TAB_BAR_HEIGHT = 64;
/** The Apps tab's stack is on its first screen, Home (app/(tabs)/apps/index.tsx), or has not drawn yet. */
export function atHome(route: TabBarProps["state"]["routes"][number]): boolean {
  const nested = route.state;
  if (!nested || nested.index == null) return true;
  return nested.index === 0 && nested.routes[0]?.name === "index";
}

// The pill floats this far above the home indicator, or above the screen edge when there is none.
export const dockBottom = (insetBottom: number) => Math.max(insetBottom, SPACE.sm + SPACE.xs);

/**
 * The bar floats over the tab screens, so nothing reserves its space. Every tab screen pads its scroll content and
 * scroll indicator by this much so the last row clears the pill (HIG: content is never obscured by bars).
 */
export function useFloatingTabBarInset() {
  const { bottom } = useSafeAreaInsets();
  return TAB_BAR_HEIGHT + dockBottom(bottom) + SPACE.sm;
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
  return <View pointerEvents="none" testID="tab-bar-edge" style={[styles.edge, { height }]} />;
}

export function FloatingTabBar({
  state,
  navigation,
  insets,
  hidden = false,
  orb,
  locked = false,
  tone = "light",
}: FloatingTabBarProps) {
  const reduceTransparency = useReduceTransparency();
  if (hidden) return null;
  const band = tone === "band";
  const dark = tone === "dark";
  const glass = Platform.OS === "ios" && !reduceTransparency && !band;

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
    return (
      <PressableScale
        key={route.key}
        onPress={onPress}
        disabled={locked}
        accessibilityRole="tab"
        accessibilityLabel={label}
        accessibilityHint={focused && name === "apps" && atHome(route) ? "Shows all apps" : undefined}
        accessibilityState={{ selected: focused }}
        testID={`tab-${name}`}
        style={styles.slot}
      >
        <View
          style={[
            styles.capsule,
            focused && !band && (dark ? styles.capsuleOnDark : styles.capsuleOn),
            locked && styles.locked,
          ]}
        >
          <Icon name={icon} size={24} tone={focused ? "ink" : band ? "ink3" : "ink2"} strokeWidth={focused ? 2 : 1.7} />
        </View>
      </PressableScale>
    );
  };

  const bar = (
    <View pointerEvents="box-none" testID="tab-bar-dock" style={[styles.dock, { bottom: dockBottom(insets.bottom) }]}>
      <View
        accessibilityRole="tablist"
        testID="tab-bar"
        style={[
          styles.pill,
          band ? styles.bare : dark ? (glass ? styles.pillDark : styles.opaqueDark) : !glass && styles.opaque,
        ]}
      >
        {glass ? (
          // The glass is clipped to the pill on its own, so the orb can swell past the bar's edge (×1.25 recording).
          <View pointerEvents="none" style={styles.glass}>
            <BlurView
              testID="tab-bar-blur"
              intensity={60}
              tint={dark ? "systemChromeMaterialDark" : "systemChromeMaterialLight"}
              style={StyleSheet.absoluteFill}
            />
          </View>
        ) : null}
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
  return band || dark ? <DarkInkProvider>{bar}</DarkInkProvider> : bar;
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
    borderRadius: RADII.pill,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.line,
  },
  glass: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: RADII.pill,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  opaque: { backgroundColor: COLORS.bg },
  // Over Notifications' black the pill keeps its edge in the dark ground's hairline. Opaque, it takes the dark
  // ground's raised surface: lighter than the ground, as a dark interface's elevated layer is (HIG Dark Mode), so it
  // never reads as a black strip across the rows.
  pillDark: { borderColor: DARK_INK.line },
  opaqueDark: { borderColor: DARK_INK.line, backgroundColor: DARK_INK.surface },
  // The band's own black: unseen on Home's band, and still a ground for the light icons wherever the sheet runs
  // under the bar (the starters, very large text).
  bare: { borderWidth: 0, backgroundColor: HOME.band },
  edge: { position: "absolute", left: 0, right: 0, bottom: 0, experimental_backgroundImage: HOME.edge },
  slot: { flex: 1, alignItems: "center", justifyContent: "center" },
  locked: { opacity: 0.4 },
  capsule: {
    width: 64,
    height: 48,
    borderRadius: RADII.pill,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  capsuleOn: { backgroundColor: COLORS.surface2 },
  capsuleOnDark: { backgroundColor: DARK_INK.surface2 },
});
