// Home's app switcher: the person's apps in a row of big names, in the apps grid's order, the selected one bright white
// on a pill of dark glass (GlassSurface; the band's raised grey where Liquid Glass is not available) and the others a
// muted white that blends into the band. Names only, no icons, no extra colour. It follows `progress` (the selected
// index, fractional mid-swipe) on the UI thread: the row slides so the selected name sits near the left edge with the
// one before it peeking in, the colours cross over, and the glass pill slides and stretches from one name to the next
// (it stays on the last app while the swipe reaches for "+ New"). Swiping anywhere on Home drives `progress` (HomeScreen); a tap on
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
import { GlassSurface } from "@/ui/GlassSurface";
import { MIN_TARGET, PressableScale } from "@/ui/Pressable";
import { TEXT_SCALE_CAP } from "@/ui/Text";
import { DARK_INK, HOME, RADII, SPACE, TEXT } from "@/ui/tokens";

import { NameShine, useBinName } from "./BinFlight";

/** Space between two names (the reference's 24 pt). */
const GAP = SPACE.lg;
/** How far in from the left the selected name sits once the row has scrolled (the name before it peeks in). */
const PEEK = 64;
/** The glass pill's room either side of the selected name, and above and below it. */
const PILL_X = 14;
const PILL_Y = 6;
/** A name's line height (the title role). */
const NAME_LINE = TEXT.title.lineHeight;
/** The pill's height at the default text size: the name's 30 pt line and 6 pt over and under it, 42 pt as in the reference. */
const PILL_HEIGHT = NAME_LINE + PILL_Y * 2;
/**
 * The switcher's height at the default text size: a 44 pt row of touch targets ("+ New"'s, and the names' with their
 * hit slop), the 42 pt pill centred in it.
 */
export const SWITCHER_HEIGHT = Math.max(MIN_TARGET, PILL_HEIGHT);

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
  const [bases, setBases] = useState<Record<number, { x: number; width: number }>>({});
  const measure = useCallback((i: number, x: number, width: number) => {
    setBases((prev) => (prev[i]?.x === x && prev[i]?.width === width ? prev : { ...prev, [i]: { x, width } }));
  }, []);
  // The names' line as drawn (taller with larger text): the pill is that and PILL_Y over and under it. A pill taller
  // than the row (very large text) gets the difference as the switcher's own padding, so it is never clipped.
  const [nameLine, setNameLine] = useState<number>(NAME_LINE);
  const onNameLine = useCallback((h: number) => setNameLine((prev) => (prev === h ? prev : h)), []);
  const pillHeight = nameLine + PILL_Y * 2;
  const overhang = Math.max(0, (pillHeight - Math.max(MIN_TARGET, nameLine)) / 2);
  // Every app, then "+ New" at apps.length.
  const count = apps.length + 1;
  const indexes = Array.from({ length: count }, (_, i) => i);
  const xs = indexes.map((i) => bases[i]?.x ?? 0);
  const widths = indexes.map((i) => bases[i]?.width ?? 0);
  const ready = indexes.every((i) => bases[i] != null);
  // The names' own indexes: the pill never moves onto "+ New".
  const named = indexes.slice(0, apps.length);

  // The row slides left once the selected name is past PEEK, so the one before it shows its tail. The first name sits
  // PILL_X in, so its pill's edge lines up with the Today card's below.
  const row = useAnimatedStyle(() => {
    if (!ready || xs.length < 2) return { transform: [{ translateX: SPACE.md + PILL_X }] };
    const base = interpolate(progress.get(), indexes, xs, Extrapolation.CLAMP);
    return { transform: [{ translateX: SPACE.md + PILL_X - Math.max(0, base - PEEK) }] };
  });
  // The glass under the selected name: from one name's box to the next as `progress` runs between them.
  const pill = useAnimatedStyle(() => {
    if (!ready || named.length === 0) return { opacity: 0 };
    const at = (values: number[]) =>
      named.length === 1 ? values[0] : interpolate(progress.get(), named, values, Extrapolation.CLAMP);
    return {
      opacity: 1,
      width: at(widths.slice(0, named.length)) + PILL_X * 2,
      transform: [{ translateX: at(xs.slice(0, named.length)) - PILL_X }],
    };
  });

  return (
    <View style={[styles.clip, { paddingVertical: overhang }]} accessibilityRole="tablist" testID="home-switcher">
      <Animated.View style={[styles.row, row]}>
        <Animated.View pointerEvents="none" style={[styles.pill, pill]} testID="home-switcher-pill">
          <GlassSurface dark style={[styles.glass, { height: pillHeight }]} testID="home-switcher-glass" />
        </Animated.View>
        {apps.map((app, i) => (
          <SwitcherItem
            key={app.slug}
            app={app}
            index={i}
            progress={progress}
            selected={i === selected}
            onSelect={onSelect}
            onMeasure={measure}
            onNameLine={i === 0 ? onNameLine : undefined}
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
  onMeasure: (index: number, x: number, width: number) => void;
  /** Reports the name's line height as drawn (the first name only: they share a look). */
  onNameLine?: (height: number) => void;
};

function SwitcherItem({ app, index, progress, selected, onSelect, onMeasure, onNameLine }: ItemProps) {
  const near = (p: number) => {
    "worklet";
    return Math.max(0, 1 - Math.abs(p - index));
  };
  const { increaseContrast } = useDisplayPrefs();
  const { rest, selected: lit } = switcherInks(increaseContrast);
  const name = useAnimatedStyle(() => ({
    color: interpolateColor(near(progress.get()), [0, 1], [rest, lit]),
  }));
  const onLayout = (e: LayoutChangeEvent) =>
    onMeasure(index, Math.round(e.nativeEvent.layout.x), Math.round(e.nativeEvent.layout.width));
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
          onLayout={onNameLine ? (e) => onNameLine(Math.round(e.nativeEvent.layout.height)) : undefined}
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

/**
 * "+ New": smaller and quieter than the names (the label role in ink3), so it never reads as an app; lit as the swipe
 * reaches it, and still a 44 pt target on the pager's last step. It opens Build rather than being selected.
 */
function NewItem({ index, progress, onNew, onMeasure }: NewItemProps) {
  const { increaseContrast } = useDisplayPrefs();
  const lit = DARK_INK.ink;
  const rest = increaseContrast ? DARK_INK.ink2 : DARK_INK.ink3;
  const name = useAnimatedStyle(() => ({
    color: interpolateColor(Math.max(0, 1 - Math.abs(progress.get() - index)), [0, 1], [rest, lit]),
  }));
  const onLayout = (e: LayoutChangeEvent) =>
    onMeasure(index, Math.round(e.nativeEvent.layout.x), Math.round(e.nativeEvent.layout.width));
  return (
    <View onLayout={onLayout} style={styles.item}>
      <PressableScale
        onPress={onNew}
        accessibilityRole="button"
        accessibilityLabel="New app"
        accessibilityHint="Opens the templates to start a new app"
        testID="home-switcher-new"
        style={styles.newHit}
      >
        <Animated.Text
          allowFontScaling
          maxFontSizeMultiplier={TEXT_SCALE_CAP}
          numberOfLines={1}
          style={[styles.newText, name]}
        >
          {NEW_APP_LABEL}
        </Animated.Text>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  // A row parent, so the names keep their full width past the screen's edge (flexShrink 0) and are clipped there.
  clip: { flexDirection: "row", overflow: "hidden", minHeight: SWITCHER_HEIGHT },
  // As tall as its tallest target ("+ New"'s 44 pt), the names centred in it.
  row: { flexDirection: "row", alignItems: "center", gap: GAP, flexShrink: 0 },
  // Behind the names, centred on the row as they are; its left edge and width follow `progress`, its height the name's
  // line and PILL_Y over and under it (42 pt at the default size).
  pill: { position: "absolute", left: 0, top: -PILL_Y, bottom: -PILL_Y, justifyContent: "center" },
  glass: { borderRadius: RADII.pill, borderCurve: "continuous" },
  item: { flexShrink: 0 },
  name: TEXT.title,
  newHit: { minHeight: MIN_TARGET, justifyContent: "center" },
  newText: TEXT.label,
});
