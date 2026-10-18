// Home's app switcher: the person's apps in a row of big names, in the apps grid's order, the selected one in blue
// with its glyph before it. It follows `progress` (the selected index, fractional mid-swipe) on the UI thread: the row
// slides so the selected name sits near the left edge with the one before it peeking in, the glyph moves along and the
// colours cross over. Swiping anywhere on Home drives `progress` (HomeScreen); a tap on a name selects it.
import { useCallback, useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  type SharedValue,
} from "react-native-reanimated";

import type { AppIconApp } from "@/features/apps/AppIcon";
import { useDisplayPrefs } from "@/ui/display-prefs";
import { PressableScale } from "@/ui/Pressable";
import { DARK_INK, FONTS, HOME, SPACE } from "@/ui/tokens";

import { AppGlyph } from "./AppGlyph";

/** Space between two names. */
const GAP = SPACE.xl;
/** The glyph's box and the space after it: the selected name moves right by both. */
const GLYPH = 28;
const GLYPH_GAP = SPACE.sm + SPACE.xs;
const SHIFT = GLYPH + GLYPH_GAP;
/** How far in from the left the selected app's glyph sits once the row has scrolled (the name before it peeks in). */
const PEEK = 64;

type Props = {
  apps: readonly AppIconApp[];
  /** The selected index; fractional while a swipe is between two apps. */
  progress: SharedValue<number>;
  selected: number;
  onSelect: (index: number) => void;
};

export function AppSwitcher({ apps, progress, selected, onSelect }: Props) {
  const [bases, setBases] = useState<Record<number, number>>({});
  const measure = useCallback((i: number, x: number) => {
    setBases((prev) => (prev[i] === x ? prev : { ...prev, [i]: x }));
  }, []);
  const xs = apps.map((_, i) => bases[i] ?? 0);
  const ready = apps.every((_, i) => bases[i] != null);
  const indexes = apps.map((_, i) => i);

  // The row slides left once the selected name is past PEEK, so the one before it shows its tail.
  const row = useAnimatedStyle(() => {
    if (!ready || xs.length < 2) return { transform: [{ translateX: SPACE.md }] };
    const base = interpolate(progress.get(), indexes, xs, Extrapolation.CLAMP);
    return { transform: [{ translateX: SPACE.md - Math.max(0, base - PEEK) }] };
  });

  return (
    <View style={styles.clip} accessibilityRole="tablist" testID="home-switcher">
      <Animated.View style={[styles.row, row]}>
        {apps.map((app, i) => (
          <SwitcherItem
            key={app.slug}
            app={app}
            index={i}
            progress={progress}
            selected={i === selected}
            onSelect={onSelect}
            onMeasure={measure}
          />
        ))}
      </Animated.View>
    </View>
  );
}

type ItemProps = {
  app: AppIconApp;
  index: number;
  progress: SharedValue<number>;
  selected: boolean;
  onSelect: (index: number) => void;
  onMeasure: (index: number, x: number) => void;
};

function SwitcherItem({ app, index, progress, selected, onSelect, onMeasure }: ItemProps) {
  // Every name from the selected one on sits SHIFT further right, leaving the glyph its room before the selected one.
  const shifted = useAnimatedStyle(() => ({
    transform: [{ translateX: SHIFT * Math.min(1, Math.max(0, index - progress.get() + 1)) }],
  }));
  const near = (p: number) => {
    "worklet";
    return Math.max(0, 1 - Math.abs(p - index));
  };
  // Under Increase Contrast the other names step up a tone, as the house Text's quiet tones do.
  const { increaseContrast } = useDisplayPrefs();
  const rest = increaseContrast ? DARK_INK.ink2 : DARK_INK.ink3;
  const name = useAnimatedStyle(() => ({
    color: interpolateColor(near(progress.get()), [0, 1], [rest, HOME.active]),
  }));
  const glyph = useAnimatedStyle(() => ({ opacity: near(progress.get()) }));
  const onLayout = (e: LayoutChangeEvent) => onMeasure(index, Math.round(e.nativeEvent.layout.x));

  return (
    <Animated.View onLayout={onLayout} style={[styles.item, shifted]}>
      <Animated.View pointerEvents="none" style={[styles.glyph, glyph]}>
        <AppGlyph app={app} size={22} />
      </Animated.View>
      <PressableScale
        onPress={() => onSelect(index)}
        accessibilityRole="tab"
        accessibilityLabel={app.name}
        accessibilityState={{ selected }}
        testID={`home-app-${app.slug}`}
      >
        <Animated.Text allowFontScaling maxFontSizeMultiplier={2} numberOfLines={1} style={[styles.name, name]}>
          {app.name}
        </Animated.Text>
      </PressableScale>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // A row parent, so the names keep their full width past the screen's edge (flexShrink 0) and are clipped there.
  clip: { flexDirection: "row", overflow: "hidden", minHeight: 36 },
  row: { flexDirection: "row", alignItems: "center", gap: GAP, flexShrink: 0 },
  item: { flexShrink: 0 },
  glyph: {
    position: "absolute",
    left: -SHIFT,
    top: 0,
    bottom: 0,
    width: GLYPH,
    alignItems: "center",
    justifyContent: "center",
  },
  name: { fontFamily: FONTS.semibold, fontSize: 30, lineHeight: 36, letterSpacing: -0.6 },
});
