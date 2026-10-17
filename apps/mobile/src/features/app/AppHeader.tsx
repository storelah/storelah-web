// The top of an app page (web AppHeader.tsx). The native header carries the back button and the palette button; under
// it sit the app's name as the page title (with a chevron when there is a description: tapping the title shows or hides
// it), the description (hidden at first), the appearance panel while the palette is open, and the view switcher. No
// app icon: the title is the app's identity here. The whole block is where an entry filed into this app flies to after
// a capture; the name is edited from the Settings view and from the Apps tab's edit mode.
import { useEffect, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";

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

/** The chevron's turn when the description shows or hides: a small state change, so 200ms on the strong ease-out. */
const TURN = { duration: 200, easing: EASE_OUT } as const;

export function AppHeader({
  app,
  paletteOpen,
  children,
}: {
  app: AppBundle["app"];
  paletteOpen: boolean;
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
  titleRow: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: SPACE.xs, minHeight: 44 },
  title: { flexShrink: 1, fontSize: TYPE.xxl, lineHeight: 36 },
  palette: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22 },
  paletteOn: { backgroundColor: COLORS.surface },
});
