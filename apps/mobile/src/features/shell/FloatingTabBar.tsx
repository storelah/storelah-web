// The app's navigation: one floating pill, Apps · orb · Notifications (04-DESIGN-SYSTEM.md, the one deviation from NativeTabs:
// the orb is an action, not a tab). Blurred glass on iOS, in the light chrome material or, over Notifications' black,
// the dark one; opaque on Android and under Reduce Transparency. On Home's band it has no pill of its own, and between
// Home and a page pushed over it the two looks cross-fade with the push itself. Tab switches never animate, so the
// selected capsule just moves.
import { BlurView } from "expo-blur";
import { router, type Tabs } from "expo-router";
import { createContext, useContext, useMemo, type ComponentProps, type ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useDerivedValue, type SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LINKS } from "@/lib/links";
import { Icon, type IconName } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { COLORS, DARK_INK, DarkInkProvider, HOME, InkProvider, RADII, SPACE } from "@/ui/tokens";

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
  /**
   * With tone "light": how much of Home's band shows over it, 0..1 (features/shell/home-shown.ts, written by Home's own
   * stack transition), so the bar turns from the band to the glass and back frame by frame with the screens, the back
   * swipe included.
   */
  band?: SharedValue<number>;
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

/**
 * How much of Home's band look the bar shows (0..1), and whether its other look is the dark glass: the capture orb in
 * the middle slot reads it to cross-fade its own face and badge with the bar.
 */
export type BarGround = { band: SharedValue<number>; dark: boolean };
const BarGroundContext = createContext<BarGround | null>(null);

/** The bar's ground for what sits in it (the orb); null outside the bar. */
export function useBarGround(): BarGround | null {
  return useContext(BarGroundContext);
}

/** Close enough to either end to be at it: a cancelled back swipe leaves the progress a hair off 0. */
const SNAP = 0.02;

export function FloatingTabBar({
  state,
  navigation,
  insets,
  hidden = false,
  orb,
  locked = false,
  tone = "light",
  band,
}: FloatingTabBarProps) {
  const reduceTransparency = useReduceTransparency();
  const dark = tone === "dark";
  const glass = Platform.OS === "ios" && !reduceTransparency;
  // Both looks are always drawn, the band's over the glass, and only the band's opacity changes: the tree never
  // changes with the ground (no remount, no flash), and the blur underneath is never faded (a UIVisualEffectView
  // under a fading parent draws broken until it is opaque again).
  const mix = useDerivedValue(() => {
    if (tone === "band") return 1;
    if (tone === "dark" || !band) return 0;
    const v = band.get();
    return v < SNAP ? 0 : v > 1 - SNAP ? 1 : v;
  }, [tone, band]);
  // Squared: on the way to a page the band's black goes early, before it can read as a dark pill over the page's
  // white; on the way back it comes late, once Home's band is there under it again.
  const bandLook = useAnimatedStyle(() => ({ opacity: mix.get() * mix.get() }));
  const otherLook = useAnimatedStyle(() => ({ opacity: 1 - mix.get() * mix.get() }));
  const ground = useMemo(() => ({ band: mix, dark }), [mix, dark]);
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
        <View style={[styles.capsule, locked && styles.locked]}>
          {/* The selected tab's capsule is the glass look's alone: on the band the glyph sits bare. */}
          {focused ? (
            <Animated.View
              pointerEvents="none"
              testID={`tab-${name}-capsule`}
              style={[styles.capsuleFill, dark ? styles.capsuleOnDark : styles.capsuleOn, otherLook]}
            />
          ) : null}
          <Animated.View style={otherLook} testID={`tab-${name}-glyph`}>
            <InkProvider dark={dark}>
              <Icon name={icon} size={24} tone={focused ? "ink" : "ink2"} strokeWidth={weight} />
            </InkProvider>
          </Animated.View>
          <Animated.View style={[styles.overlay, bandLook]} testID={`tab-${name}-glyph-band`}>
            <DarkInkProvider>
              <Icon name={icon} size={24} tone={focused ? "ink" : "ink3"} strokeWidth={weight} />
            </DarkInkProvider>
          </Animated.View>
        </View>
      </PressableScale>
    );
  };

  return (
    <BarGroundContext.Provider value={ground}>
      <View pointerEvents="box-none" testID="tab-bar-dock" style={[styles.dock, { bottom: dockBottom(insets.bottom) }]}>
        <View accessibilityRole="tablist" testID="tab-bar" style={styles.pill}>
          {/* The glass (or, without it, the opaque pill) with its hairline edge, clipped to the pill on its own so the
              orb can swell past the bar's edge (×1.25 recording). */}
          <View
            pointerEvents="none"
            testID="tab-bar-glass"
            style={[
              styles.layer,
              dark ? styles.edgeDark : styles.edge,
              !glass && (dark ? styles.opaqueDark : styles.opaque),
            ]}
          >
            {glass ? (
              <BlurView
                testID="tab-bar-blur"
                intensity={60}
                tint={dark ? "systemChromeMaterialDark" : "systemChromeMaterialLight"}
                style={StyleSheet.absoluteFill}
              />
            ) : null}
          </View>
          {/* Home's band: its own black over the glass, edge and all, so the glyphs sit straight on the band. */}
          <Animated.View pointerEvents="none" testID="tab-bar-band" style={[styles.layer, styles.bare, bandLook]} />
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
    </BarGroundContext.Provider>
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
  edge: { borderWidth: StyleSheet.hairlineWidth, borderColor: COLORS.line },
  opaque: { backgroundColor: COLORS.bg },
  // Over Notifications' black the pill keeps its edge in the dark ground's hairline. Opaque, it takes the dark
  // ground's raised surface: lighter than the ground, as a dark interface's elevated layer is (HIG Dark Mode), so it
  // never reads as a black strip across the rows.
  edgeDark: { borderWidth: StyleSheet.hairlineWidth, borderColor: DARK_INK.line },
  opaqueDark: { backgroundColor: DARK_INK.surface },
  // The band's own black: unseen on Home's band, and still a ground for the light icons wherever the sheet runs
  // under the bar (the starters, very large text). A point past the glass on every side, so no sliver of the glass's
  // anti-aliased edge shows round it.
  bare: { top: -1, right: -1, bottom: -1, left: -1, backgroundColor: HOME.band },
  edgeFade: { position: "absolute", left: 0, right: 0, bottom: 0, experimental_backgroundImage: HOME.edge },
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
  capsuleFill: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: RADII.pill,
    borderCurve: "continuous",
  },
  overlay: { position: "absolute" },
  capsuleOn: { backgroundColor: COLORS.surface2 },
  capsuleOnDark: { backgroundColor: DARK_INK.surface2 },
});
