// Home's shelf (the Templates board's round 46: appsGrid's `.shelf`, `.poster`, `.shf-dots`): one tall poster per app in
// a sideways snap row, the next always peeking in, then "Add an app" as the last poster, and a dot per poster under it.
//
// A poster is its template's (lookOf(templateSlug).poster: its fill, its words, its name chip, its button and four
// rings; a template without one takes storelah's blue), so a new template brings its own with no change here. On it:
// the app's name on a chip, its figure over its label ("RM 12" over "left today"), its one-tap add on a white button
// ("Add a spend +") and "Open", which opens the app's Home page. The Add poster is grey with a dashed edge and the grey
// plus sticker; it opens the Templates page.
//
// The dots follow the shelf (the poster nearest the middle, the first and last at the ends) and a tap on one moves the
// shelf to its poster. With no app there is only the Add poster, and no dots.
import { memo, useCallback, useMemo, useRef, useState } from "react";
import {
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";

import { PaletteRings } from "@/ui/PaletteRings";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Sticker } from "@/ui/Sticker";
import { Text } from "@/ui/Text";
import { FONTS, lookOf, ON_POSTER, POSTER_RINGS_AT, RINGS, useShelfInk, type Poster, type ShelfInk } from "@/ui/tokens";

import { SHELF, shelfAt, shelfOffsets } from "./layout";

export const ADD_AN_APP = "Add an app";
/** A figure longer than this is set smaller (`.po-big.long`: 46 for 68). */
export const LONG_FIGURE = 6;
/** The Add poster's sticker (`.poster.add .add-stk`). */
export const ADD_STICKER = 72;

/** A poster's one-tap add: its button, or the button's place while its form's tables are read. */
export type PosterAction = { kind: "add"; label: string; onPress: () => void } | { kind: "wait" };

/** One app as the shelf draws it. `figure` is null while it's read, and when the app has none. */
export type ShelfApp = {
  slug: string;
  name: string;
  templateSlug: string | null | undefined;
  figure: string | null;
  caption: string | null;
  action: PosterAction | null;
};

/** A plus or a chevron in a colour of the poster's own (ui/Icon draws only the page's tones). */
export function Glyph({ name, size, color }: { name: "plus" | "chevron"; size: number; color: string }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Path
        d={name === "plus" ? "M12 5v14M5 12h14" : "m9 6 6 6-6 6"}
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

/** One app's poster. The poster itself is not a button: its add and "Open" are, each its own. */
const PosterCard = memo(function PosterCard({
  app,
  waiting,
  onOpen,
}: {
  app: ShelfApp;
  /** Its figure is still being read: a block stands where it goes. */
  waiting: boolean;
  onOpen: (slug: string) => void;
}) {
  const poster: Poster = lookOf(app.templateSlug).poster;
  const long = (app.figure?.length ?? 0) > LONG_FIGURE;
  return (
    <View
      style={[styles.poster, { backgroundColor: poster.bg }]}
      accessibilityLabel={app.name}
      testID={`home-poster-${app.slug}`}
    >
      {/* Outermost first: the rings are kept from the centre outwards. */}
      <PaletteRings colors={[...poster.rings].reverse()} radii={RINGS.poster} at={POSTER_RINGS_AT} />
      <View style={[styles.chip, { backgroundColor: poster.chip }]}>
        <Text style={[styles.chipWords, { color: poster.chipInk }]} accessibilityRole="header" numberOfLines={1}>
          {app.name}
        </Text>
      </View>
      <View style={styles.figureBox}>
        {app.figure ? (
          <Text
            style={[styles.figure, long ? styles.figureLong : null, { color: poster.ink }]}
            numberOfLines={1}
            tabular
            testID={`home-poster-figure-${app.slug}`}
          >
            {app.figure}
          </Text>
        ) : waiting ? (
          <Skeleton width={150} height={56} radius={14} />
        ) : null}
        {app.caption ? (
          <Text style={[styles.label, { color: poster.ink }]} numberOfLines={1}>
            {app.caption}
          </Text>
        ) : null}
      </View>
      <View style={styles.acts}>
        {app.action?.kind === "add" ? (
          <PressableScale
            onPress={app.action.onPress}
            accessibilityRole="button"
            accessibilityLabel={app.action.label}
            style={styles.add}
            testID={`home-poster-add-${app.slug}`}
          >
            <Text style={[styles.actWords, styles.addWords, { color: poster.button }]} numberOfLines={1}>
              {app.action.label}
            </Text>
            <Glyph name="plus" size={18} color={poster.button} />
          </PressableScale>
        ) : app.action ? (
          <View pointerEvents="none" style={[styles.add, styles.addWaiting]} />
        ) : (
          <View style={styles.noAdd} />
        )}
        <PressableScale
          onPress={() => onOpen(app.slug)}
          accessibilityRole="button"
          accessibilityLabel={`Open ${app.name}`}
          style={[styles.open, { backgroundColor: poster.button }]}
          testID={`home-poster-open-${app.slug}`}
        >
          <Text style={[styles.actWords, styles.openWords]} numberOfLines={1}>
            Open
          </Text>
        </PressableScale>
      </View>
    </View>
  );
});

/** The last poster: grey with a dashed edge, the grey plus sticker over "Add an app". */
function AddPoster({ ink, onPress }: { ink: ShelfInk; onPress: () => void }) {
  return (
    <PressableScale
      onPress={onPress}
      haptic="light"
      accessibilityRole="button"
      accessibilityLabel={ADD_AN_APP}
      style={[styles.poster, styles.addPoster, { backgroundColor: ink.add, borderColor: ink.addLine }]}
      testID="home-add-app"
    >
      <Sticker id="plus" size={ADD_STICKER} testID="home-add-sticker" />
      <Text style={[styles.addTitle, { color: ink.ink }]} numberOfLines={1}>
        {ADD_AN_APP}
      </Text>
    </PressableScale>
  );
}

export type ShelfProps = {
  /** The apps, in the person's order; null while they're read (a poster's block stands in). */
  apps: readonly ShelfApp[] | null;
  /** The apps' figures are still being read. */
  waiting: boolean;
  /** "Open" on a poster: the app's Home page. */
  onOpen: (slug: string) => void;
  /** The Add poster: the Templates page. */
  onAdd: () => void;
};

export function Shelf({ apps, waiting, onOpen, onAdd }: ShelfProps) {
  const ink = useShelfInk();
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const scroll = useRef<ScrollView>(null);
  const [at, setAt] = useState(0);
  // One poster per app (one block while the apps are read), then the Add poster.
  const posters = apps?.length ?? (apps ? 0 : 1);
  const widths = useMemo(() => [...Array.from({ length: posters }, () => SHELF.poster), SHELF.add], [posters]);
  const offsets = useMemo(() => shelfOffsets(widths, width), [widths, width]);
  const names = useMemo(() => [...(apps ?? []).map((a) => a.name), ADD_AN_APP], [apps]);
  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const next = shelfAt(e.nativeEvent.contentOffset.x, widths, width);
      setAt((was) => (was === next ? was : next));
    },
    [widths, width],
  );
  const go = (i: number) => {
    scroll.current?.scrollTo({ x: offsets[i] ?? 0, animated: !reduced });
    setAt(i);
  };
  const shown = Math.min(at, widths.length - 1);
  return (
    <View testID="home-shelf">
      <ScrollView
        ref={scroll}
        horizontal
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        snapToOffsets={offsets}
        snapToStart={false}
        snapToEnd={false}
        disableIntervalMomentum
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={styles.row}
        testID="home-shelf-row"
      >
        {apps ? (
          apps.map((app) => <PosterCard key={app.slug} app={app} waiting={waiting} onOpen={onOpen} />)
        ) : (
          <Skeleton width={SHELF.poster} height={SHELF.height} radius={SHELF.radius} testID="home-shelf-loading" />
        )}
        <AddPoster ink={ink} onPress={onAdd} />
      </ScrollView>
      {/* One dot a poster; with only the Add poster there is nothing to move between. */}
      {apps?.length ? (
        <View style={styles.dots} accessibilityRole="tablist" accessibilityLabel="Apps" testID="home-shelf-dots">
          {names.map((name, i) => (
            <PressableScale
              key={i}
              onPress={() => go(i)}
              feedback="none"
              accessibilityRole="tab"
              accessibilityLabel={name}
              accessibilityState={{ selected: i === shown }}
              style={styles.dotHit}
              testID={`home-shelf-dot-${i}`}
            >
              <View
                style={[
                  styles.dot,
                  { backgroundColor: ink.dot },
                  i === shown && [styles.dotOn, { backgroundColor: ink.dotOn }],
                ]}
              />
            </PressableScale>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // `.shelf`: 16 over the posters, 6 under, the page's 20 gutter, 12 between.
  row: { gap: SHELF.gap, paddingTop: SHELF.top, paddingBottom: SHELF.bottom, paddingHorizontal: SHELF.gutter },
  // `.poster`: 284 by 404, radius 38, 22 in; its rings are cut to it.
  poster: {
    width: SHELF.poster,
    height: SHELF.height,
    padding: SHELF.pad,
    borderRadius: SHELF.radius,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  // `.po-nm`: pulled 4 up and 6 left into the poster's padding; 8 by 14 in, radius 18.
  chip: {
    alignSelf: "flex-start",
    maxWidth: "100%",
    marginTop: -4,
    marginLeft: -6,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderCurve: "continuous",
  },
  chipWords: { fontFamily: FONTS.semibold, fontSize: 20, lineHeight: 24 },
  figureBox: { marginTop: "auto" },
  // `.po-big`: 68 on a 0.9 line, -0.04em; `.long` 46.
  figure: { fontFamily: FONTS.semibold, fontSize: 68, lineHeight: 62, letterSpacing: -2.72 },
  figureLong: { fontSize: 46, lineHeight: 42, letterSpacing: -1.84 },
  // `.po-lbl`: 6 under the figure.
  label: { marginTop: 6, fontFamily: FONTS.semibold, fontSize: 20, lineHeight: 24 },
  // `.po-acts`: 20 under the label, 8 between.
  acts: { flexDirection: "row", gap: 8, marginTop: 20 },
  // `.poster .ac-act`: white, 52 high, fully round, 18 in before its words and 14 after its plus.
  add: {
    flex: 1,
    minWidth: 0,
    height: 52,
    paddingLeft: 18,
    paddingRight: 14,
    borderRadius: 26,
    borderCurve: "continuous",
    backgroundColor: ON_POSTER.button,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 4,
  },
  addWaiting: { opacity: 0.5 },
  noAdd: { flex: 1 },
  actWords: { fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 20 },
  addWords: { flexShrink: 1 },
  // `.po-open`: 52 high, 17 in, the poster's button colour with white words.
  open: { height: 52, paddingHorizontal: 17, borderRadius: 26, borderCurve: "continuous", justifyContent: "center" },
  openWords: { color: ON_POSTER.openInk },
  // `.poster.add`: 220 wide, a 2 pt dashed edge, the sticker 16 over its words.
  addPoster: {
    width: SHELF.add,
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
    borderWidth: 2,
    borderStyle: "dashed",
  },
  addTitle: { fontFamily: FONTS.semibold, fontSize: 20, lineHeight: 24 },
  // `.shf-dots`: 6 under the shelf; each dot's button 28 high, 3 in at its sides.
  dots: { flexDirection: "row", justifyContent: "center", paddingTop: 6 },
  dotHit: { height: 28, paddingHorizontal: 3, alignItems: "center", justifyContent: "center" },
  // 6 round; the poster in view 16 wide in the brand's blue.
  dot: { width: 6, height: 6, borderRadius: 3 },
  dotOn: { width: 16 },
});
