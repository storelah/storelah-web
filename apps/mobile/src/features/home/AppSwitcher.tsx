// Home's app switcher: the person's apps in a row of big names, in the apps grid's order, the selected one in blue.
// Names only, no icons: the colour and the position carry the selection. It follows `progress` (the selected index,
// fractional mid-swipe) on the UI thread: the row slides so the selected name sits near the left edge with the one
// before it peeking in, and the colours cross over. Swiping anywhere on Home drives `progress` (HomeScreen); a tap on
// a name selects it.
import { useCallback, useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  type SharedValue,
} from "react-native-reanimated";

import type { AppsResponse } from "@storelah/shared/api/contracts";

import { useDisplayPrefs } from "@/ui/display-prefs";
import { PressableScale } from "@/ui/Pressable";
import { DARK_INK, FONTS, HOME, SPACE } from "@/ui/tokens";

/** Space between two names. */
const GAP = SPACE.xl;
/** How far in from the left the selected name sits once the row has scrolled (the name before it peeks in). */
const PEEK = 64;

/** What the switcher reads of an app: its key and its name. */
type SwitcherApp = Pick<AppsResponse["apps"][number], "slug" | "name">;

type Props = {
  apps: readonly SwitcherApp[];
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
  app: SwitcherApp;
  index: number;
  progress: SharedValue<number>;
  selected: boolean;
  onSelect: (index: number) => void;
  onMeasure: (index: number, x: number) => void;
};

function SwitcherItem({ app, index, progress, selected, onSelect, onMeasure }: ItemProps) {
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
  const onLayout = (e: LayoutChangeEvent) => onMeasure(index, Math.round(e.nativeEvent.layout.x));

  return (
    <View onLayout={onLayout} style={styles.item}>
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
    </View>
  );
}

const styles = StyleSheet.create({
  // A row parent, so the names keep their full width past the screen's edge (flexShrink 0) and are clipped there.
  clip: { flexDirection: "row", overflow: "hidden", minHeight: 36 },
  row: { flexDirection: "row", alignItems: "center", gap: GAP, flexShrink: 0 },
  item: { flexShrink: 0 },
  name: { fontFamily: FONTS.semibold, fontSize: 30, lineHeight: 36, letterSpacing: -0.6 },
});
