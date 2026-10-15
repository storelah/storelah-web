// The app's navigation: one floating pill, Apps · orb · Logs (04-DESIGN-SYSTEM.md, the one deviation from NativeTabs:
// the orb is an action, not a tab). Blurred glass on iOS; opaque on Android and under Reduce Transparency. Tab
// switches never animate, so the selected capsule just moves.
import { BlurView } from "expo-blur";
import type { Tabs } from "expo-router";
import type { ComponentProps, ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon, type IconName } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { COLORS, RADII, SPACE } from "@/ui/tokens";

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
};

const TABS: Record<string, { label: string; icon: IconName }> = {
  apps: { label: "Apps", icon: "apps" },
  logs: { label: "Logs", icon: "logs" },
};

export const ORB_SIZE = 56;
export const TAB_BAR_HEIGHT = 64;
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

export function FloatingTabBar({
  state,
  navigation,
  insets,
  hidden = false,
  orb,
  locked = false,
}: FloatingTabBarProps) {
  const reduceTransparency = useReduceTransparency();
  if (hidden) return null;
  const glass = Platform.OS === "ios" && !reduceTransparency;

  const tab = (name: string) => {
    const index = state.routes.findIndex((r) => r.name === name);
    const route = state.routes[index];
    if (!route) return null;
    const focused = state.index === index;
    const { label, icon } = TABS[name];
    const onPress = () => {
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
        accessibilityState={{ selected: focused }}
        testID={`tab-${name}`}
        style={styles.slot}
      >
        <View style={[styles.capsule, focused && styles.capsuleOn, locked && styles.locked]}>
          <Icon name={icon} size={24} tone={focused ? "ink" : "ink2"} strokeWidth={focused ? 2 : 1.7} />
        </View>
      </PressableScale>
    );
  };

  return (
    <View pointerEvents="box-none" testID="tab-bar-dock" style={[styles.dock, { bottom: dockBottom(insets.bottom) }]}>
      <View accessibilityRole="tablist" testID="tab-bar" style={[styles.pill, !glass && styles.opaque]}>
        {glass ? (
          // The glass is clipped to the pill on its own, so the orb can swell past the bar's edge (×1.25 recording).
          <View pointerEvents="none" style={styles.glass}>
            <BlurView
              testID="tab-bar-blur"
              intensity={60}
              tint="systemChromeMaterialLight"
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
        {tab("logs")}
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
});
