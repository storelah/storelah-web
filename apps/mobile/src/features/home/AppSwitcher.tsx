// Home's app switcher: the person's apps in a row of big names, in the apps grid's order, the selected one bright white
// and the others a muted white that blends into the band. Names only, no icons: brightness and position carry the
// selection, no extra colour. It follows `progress` (the selected index,
// fractional mid-swipe) on the UI thread: the row slides so the selected name sits near the left edge with the one
// before it peeking in, and the colours cross over. Swiping anywhere on Home drives `progress` (HomeScreen); a tap on
// a name selects it. A saved entry's paper ball lands in its app's name, which lights up blue as it does (BinFlight.tsx).
//
// After the last app comes "+ New", in the names' own look: swiped to or tapped, it opens Build (its templates first),
// as Apps' "+" does. It is never the selected app (Home springs back to the app it came from) and has no bin name, so
// a saved entry never flies into it.
import { useCallback, useRef, useState } from "react";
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
import { TEXT_SCALE_CAP } from "@/ui/Text";
import { DARK_INK, FONTS, HOME, SPACE } from "@/ui/tokens";

import { NameShine, useBinName } from "./BinFlight";

/** Space between two names. */
const GAP = SPACE.xl;
/** How far in from the left the selected name sits once the row has scrolled (the name before it peeks in). */
const PEEK = 64;

/** What the switcher reads of an app: its key and its name. */
type SwitcherApp = Pick<AppsResponse["apps"][number], "slug" | "name">;

/** What the last item says: short, in the names' own look. */
export const NEW_APP_LABEL = "+ New";

type Props = {
  apps: readonly SwitcherApp[];
  /** The selected index; fractional while a swipe is between two apps (or on its way to "+ New", at apps.length). */
  progress: SharedValue<number>;
  selected: number;
  onSelect: (index: number) => void;
  /** "+ New": opens Build on its templates. */
  onNew: () => void;
};

export function AppSwitcher({ apps, progress, selected, onSelect, onNew }: Props) {
  const [bases, setBases] = useState<Record<number, number>>({});
  const measure = useCallback((i: number, x: number) => {
    setBases((prev) => (prev[i] === x ? prev : { ...prev, [i]: x }));
  }, []);
  // Every app, then "+ New" at apps.length.
  const count = apps.length + 1;
  const indexes = Array.from({ length: count }, (_, i) => i);
  const xs = indexes.map((i) => bases[i] ?? 0);
  const ready = indexes.every((i) => bases[i] != null);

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
        <NewItem index={apps.length} progress={progress} onNew={onNew} onMeasure={measure} />
      </Animated.View>
    </View>
  );
}

/**
 * The names' inks: the selected one the band's plain white, the others a muted white that blends into the band
 * (stepped up under Increase Contrast, as the house Text's quiet tones are). Brightness alone marks the selection.
 */
export function switcherInks(increaseContrast: boolean): { selected: string; rest: string } {
  return { selected: DARK_INK.ink, rest: increaseContrast ? HOME.idleStrong : HOME.idle };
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
  const { increaseContrast } = useDisplayPrefs();
  const { rest, selected: lit } = switcherInks(increaseContrast);
  const name = useAnimatedStyle(() => ({
    color: interpolateColor(near(progress.get()), [0, 1], [rest, lit]),
  }));
  const onLayout = (e: LayoutChangeEvent) => onMeasure(index, Math.round(e.nativeEvent.layout.x));
  const self = useRef<View>(null);
  useBinName(app.slug, self);

  return (
    <View ref={self} collapsable={false} onLayout={onLayout} style={styles.item}>
      <PressableScale
        onPress={() => onSelect(index)}
        accessibilityRole="tab"
        accessibilityLabel={app.name}
        accessibilityState={{ selected }}
        testID={`home-app-${app.slug}`}
      >
        <Animated.Text
          allowFontScaling
          maxFontSizeMultiplier={TEXT_SCALE_CAP}
          numberOfLines={1}
          style={[styles.name, name]}
        >
          {app.name}
        </Animated.Text>
      </PressableScale>
      <NameShine slug={app.slug} name={app.name} />
    </View>
  );
}

type NewItemProps = Pick<ItemProps, "index" | "progress" | "onMeasure"> & { onNew: () => void };

/** "+ New": muted as an unselected name, lit as the swipe reaches it; it opens Build rather than being selected. */
function NewItem({ index, progress, onNew, onMeasure }: NewItemProps) {
  const { increaseContrast } = useDisplayPrefs();
  const { rest, selected: lit } = switcherInks(increaseContrast);
  const name = useAnimatedStyle(() => ({
    color: interpolateColor(Math.max(0, 1 - Math.abs(progress.get() - index)), [0, 1], [rest, lit]),
  }));
  const onLayout = (e: LayoutChangeEvent) => onMeasure(index, Math.round(e.nativeEvent.layout.x));
  return (
    <View onLayout={onLayout} style={styles.item}>
      <PressableScale
        onPress={onNew}
        accessibilityRole="button"
        accessibilityLabel="New app"
        accessibilityHint="Opens the templates to start a new app"
        testID="home-switcher-new"
      >
        <Animated.Text
          allowFontScaling
          maxFontSizeMultiplier={TEXT_SCALE_CAP}
          numberOfLines={1}
          style={[styles.name, name]}
        >
          {NEW_APP_LABEL}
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
