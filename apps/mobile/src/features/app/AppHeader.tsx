// The top of an app page (web AppHeader.tsx). The native header carries the back button and the palette button; under
// it sit the app's name as the page title (with a chevron when there is a description: tapping the title shows or hides
// it), the description (hidden at first), the appearance panel while the palette is open, and the view switcher. No
// app icon: the title is the app's identity here. The whole block is where an entry filed into this app flies to after
// a capture; the name is edited from the Settings view and from the Apps tab's edit mode. Scrolled under the bar, the
// name comes back as the bar's small centred title (BarTitle, useBarTitle), as a native large title collapses.
import { HeaderHeightContext } from "expo-router/react-navigation";
import { useCallback, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { StyleSheet, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { BinTarget } from "@/features/capture/BinTarget";
import type { AppBundle } from "@/lib/api/queries/apps";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { EASE_OUT, FADE_IN, FADE_OUT } from "@/ui/motion";
import { COLORS, SPACE, TYPE } from "@/ui/tokens";

import { AppAppearance } from "./AppAppearance";

/** The palette button in the native header: opens and closes the appearance panel. */
export function PaletteButton({ open, onPress }: { open: boolean; onPress: () => void }) {
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="App colour"
      accessibilityHint={open ? "Hides the colour settings" : "Shows the colour settings"}
      accessibilityState={{ expanded: open }}
      testID="app-palette"
      style={[styles.palette, open && styles.paletteOn]}
    >
      <Icon name="palette" size={22} tone={open ? "ink" : "ink2"} />
    </PressableScale>
  );
}

/** Far below any page: the bar title stays hidden until the title row has been measured. */
const UNMEASURED = 1e9;
/** The header's own buttons (back, palette) and their margins: the bar title keeps clear of them. */
const BAR_SIDES = 176;

/**
 * The bar title's scroll link. Hand `titleRef` and `measure` to AppHeader, and `onScroll` to the page's Reanimated
 * scroll view (or `onScrollJS` to a list that is not one, Recordings' FlashList). `shown` runs 0 to 1 on the UI thread
 * as the title row passes under the bar: from half under to fully under, so the two names never read twice. It follows
 * the finger, so it is not a timed animation and needs no Reduce Motion fallback.
 */
export function useBarTitle() {
  const headerHeight = useContext(HeaderHeightContext) ?? 0;
  const offset = useSharedValue(0);
  // The scroll offset at which the title row's top meets the bar's bottom edge, and the row's height.
  const edge = useSharedValue(UNMEASURED);
  const height = useSharedValue(1);
  const titleRef = useRef<View>(null);
  // In window coordinates, so it holds whether the page is drawn under a translucent bar (iOS) or below it (Android).
  const measure = useCallback(() => {
    titleRef.current?.measureInWindow((_x, y, _w, h) => {
      if (!h) return;
      edge.set(y + offset.get() - headerHeight);
      height.set(h);
    });
  }, [edge, height, offset, headerHeight]);
  useEffect(measure, [measure]);
  const onScroll = useAnimatedScrollHandler((e) => {
    offset.set(e.contentOffset.y);
  });
  const onScrollJS = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => offset.set(e.nativeEvent.contentOffset.y),
    [offset],
  );
  const shown = useDerivedValue(() =>
    interpolate(offset.get(), [edge.get() + height.get() / 2, edge.get() + height.get()], [0, 1], Extrapolation.CLAMP),
  );
  return { titleRef, measure, onScroll, onScrollJS, shown };
}

/**
 * The app's name as the native bar's small centred title, faded in by `shown` (useBarTitle). Hidden from VoiceOver:
 * the page's own title row is the heading, and the screen's `title` names it for the back menu.
 */
export function BarTitle({ name, shown }: { name: string; shown: SharedValue<number> }) {
  const { width } = useWindowDimensions();
  const fade = useAnimatedStyle(() => ({ opacity: shown.get() }));
  return (
    <Animated.View
      testID="app-bar-title"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ maxWidth: Math.max(0, width - BAR_SIDES) }, fade]}
    >
      <Text variant="heading" numberOfLines={1} accessibilityRole="none">
        {name}
      </Text>
    </Animated.View>
  );
}

/** The chevron's turn when the description shows or hides: a small state change, so 200ms on the strong ease-out. */
const TURN = { duration: 200, easing: EASE_OUT } as const;

export function AppHeader({
  app,
  paletteOpen,
  titleRef,
  onTitleLayout,
  children,
}: {
  app: AppBundle["app"];
  paletteOpen: boolean;
  /** The title row, measured for the bar title (useBarTitle). */
  titleRef?: RefObject<View | null>;
  onTitleLayout?: () => void;
  /** What closes the header: the view switcher. */
  children?: ReactNode;
}) {
  const [about, setAbout] = useState(false);
  const reduced = useReducedMotion();
  // Under Reduce Motion the chevron just flips.
  const turn = useSharedValue(0);
  useEffect(() => {
    turn.set(reduced ? (about ? 1 : 0) : withTiming(about ? 1 : 0, TURN));
  }, [about, reduced, turn]);
  const chevron = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get() * 180}deg` }] }));
  const description = app.description.trim();
  const title = (
    <Text variant="title" numberOfLines={2} style={styles.title} accessibilityRole={description ? undefined : "header"}>
      {app.name}
    </Text>
  );
  return (
    <BinTarget slug={app.slug}>
      <View testID="app-header" style={styles.header}>
        <View style={styles.top}>
          <View ref={titleRef} collapsable={false} onLayout={onTitleLayout} style={styles.titleWrap}>
            {description ? (
              <PressableScale
                onPress={() => setAbout((o) => !o)}
                accessibilityRole="button"
                accessibilityLabel={app.name}
                accessibilityHint={about ? "Hides the description" : "Shows the description"}
                accessibilityState={{ expanded: about }}
                feedback="opacity"
                testID="app-title"
                style={styles.titleRow}
              >
                {title}
                <Animated.View style={chevron}>
                  <Icon name="chevronDown" size={22} tone="ink3" />
                </Animated.View>
              </PressableScale>
            ) : (
              <View testID="app-title" style={styles.titleRow}>
                {title}
              </View>
            )}
          </View>
          {description && about ? (
            <Animated.View entering={FADE_IN} exiting={FADE_OUT}>
              <Text tone="ink2" testID="app-about">
                {description}
              </Text>
            </Animated.View>
          ) : null}
        </View>
        {paletteOpen ? <AppAppearance app={app} /> : null}
        {children}
      </View>
    </BinTarget>
  );
}

const styles = StyleSheet.create({
  header: { gap: SPACE.lg },
  top: { gap: SPACE.xs },
  titleWrap: { alignSelf: "flex-start" },
  titleRow: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: SPACE.xs, minHeight: 44 },
  title: { flexShrink: 1, fontSize: TYPE.xxl, lineHeight: 36 },
  palette: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22 },
  paletteOn: { backgroundColor: COLORS.surface },
});
