// Home's shelf (the Templates board's v88, rounds 47 and 60 to 67: appsGrid's `.shelf`, `.poster`, `.tpl-tile`,
// `.shf-dots`): one poster per app in a sideways snap row, the next always peeking in, then the Templates tile, and a
// dot per poster under it.
//
// A poster is its template's (lookOf(templateSlug).poster: its fill, its words, its name pill and four rings; a template
// without one takes storelah's blue), so a new template brings its own with no change here. The whole poster is one
// button that opens the app's page (round 47: "Tapping the card should open it"), named "Open Expenses, RM 9.50 spent
// today". On it: the app's name on a dark pill (round 67), its one-tap add as a round "+" on the chip's colour at the
// top right (its own button, over the poster's), and its figure over its label at the foot ("RM 9.50" over "spent
// today", round 84).
// The Templates tile is the soft grey with "Templates" over "Ready-made apps" and a quiet chevron disc; it opens the
// Templates page.
//
// While the account has no Expenses, the shelf leads with Expenses' own poster saying "Set up" where a figure goes, with
// no "+" and no label (round 93, the founder's 6 Dec "To-do in, Expenses after setup"; ./set-up.ts): it opens Expenses'
// setup, and once set up the real poster takes its place.
//
// The dots follow the shelf (the poster nearest the middle, the first and last at the ends) and a tap on one moves the
// shelf to its poster. With no poster there is only the tile, and no dots.
//
// A capture lands on its poster (board v92, round 69): once its app is decided the shelf glides to that poster (the Home
// store's `glide`), and each poster is where the capture's chip is tossed (a `poster` bin target, aimed at its figure),
// taking it with a small bounce.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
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

import { mixHex } from "@storelah/shared/theme/chart";

import { BinTarget } from "@/features/capture/BinTarget";
import { TourSpot } from "@/features/onboarding/spots";
import { useHomeStore } from "@/store/home";
import { iconStroke } from "@/ui/Icon";
import { PaletteRings } from "@/ui/PaletteRings";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { FONTS, lookOf, ON_POSTER, POSTER_RINGS_AT, RINGS, useShelfInk, type Poster, type ShelfInk } from "@/ui/tokens";

import { SHELF, shelfAt, shelfOffsets } from "./layout";
import { SET_UP, SET_UP_SLUG } from "./set-up";

export const TEMPLATES_TILE = { title: "Templates", sub: "Ready-made apps" };
/** A figure longer than this is set smaller (`.po-big.long`: 34 for 51). */
export const LONG_FIGURE = 6;
/** The "+" disc (round 60): 36 across, 16 in from the top and the right; the glyph 20. */
export const PLUS_DISC = { size: 36, inset: 16, glyph: 20 };
/** The Templates tile's chevron disc (round 63): 36 across, 16 in from the foot and the right. */
export const TILE_DISC = { size: 36, inset: 16, glyph: 20 };
/** A shelf drawn this soon after a glide was asked for takes it. */
const GLIDE_FRESH_MS = 2_000;
/** A poster pressed shrinks to 0.98 (a big card's lighter press). */
export const POSTER_PRESS = 0.98;

/** A poster's one-tap add: its "+", or the "+" dimmed while its form's tables are read. */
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
export function Glyph({
  name,
  size,
  color,
  strokeWidth = iconStroke(size),
}: {
  name: "plus" | "chevron";
  size: number;
  color: string;
  strokeWidth?: number;
}) {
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
        // The stroke in pt at `size`: the path is drawn on a 24 grid.
        stroke={color}
        strokeWidth={(strokeWidth * 24) / size}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

/** A template's Set up poster (./set-up.ts): its look, its name, and the setup it opens. */
export type SetUpPoster = { templateSlug: string; name: string; onPress: () => void };

/** What VoiceOver reads for a poster: "Open Expenses, RM 9.50 spent today". */
export const posterLabel = (app: ShelfApp): string =>
  [`Open ${app.name}`, [app.figure, app.caption].filter(Boolean).join(" ")].filter(Boolean).join(", ");

/** One app's poster: the poster one button, its "+" its own over it. */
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
  const action = app.action;
  // Where a capture's chip is aimed: the figure and its label.
  const figure = useRef<View>(null);
  return (
    <BinTarget slug={app.slug} kind="poster" aim={figure} style={styles.slot} testID={`home-poster-slot-${app.slug}`}>
      <PressableScale
        onPress={() => onOpen(app.slug)}
        scale={POSTER_PRESS}
        accessibilityRole="button"
        accessibilityLabel={posterLabel(app)}
        style={[styles.poster, { backgroundColor: poster.bg }]}
        testID={`home-poster-${app.slug}`}
      >
        <PosterFace poster={poster} name={app.name} />
        <View ref={figure} collapsable={false} style={styles.figureBox}>
          {app.figure ? (
            <Text
              variant={long ? "heroLong" : "hero"}
              style={{ color: poster.ink }}
              numberOfLines={1}
              tabular
              testID={`home-poster-figure-${app.slug}`}
            >
              {app.figure}
            </Text>
          ) : waiting ? (
            <View style={styles.figureWait} testID={`home-poster-figure-wait-${app.slug}`} />
          ) : null}
          {app.caption ? (
            <Text style={[styles.label, { color: poster.ink }]} numberOfLines={1}>
              {app.caption}
            </Text>
          ) : null}
        </View>
      </PressableScale>
      {action?.kind === "add" ? (
        <PressableScale
          onPress={action.onPress}
          accessibilityRole="button"
          accessibilityLabel={action.label}
          fill={{ rest: poster.chip, pressed: mixHex(poster.chip, ON_POSTER.white, 1 - ON_POSTER.pressedWhite) }}
          style={styles.plus}
          testID={`home-poster-add-${app.slug}`}
        >
          <Glyph name="plus" size={PLUS_DISC.glyph} color={ON_POSTER.white} />
        </PressableScale>
      ) : action ? (
        // Its form's tables are still being read: the "+" at half, taking no touch.
        <View
          pointerEvents="none"
          style={[styles.plus, styles.plusWaiting, { backgroundColor: poster.chip }]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          testID={`home-poster-add-wait-${app.slug}`}
        >
          <Glyph name="plus" size={PLUS_DISC.glyph} color={ON_POSTER.white} />
        </View>
      ) : null}
    </BinTarget>
  );
});

/** A poster's rings and its name on the dark pill, behind what it says at its foot. */
function PosterFace({ poster, name }: { poster: Poster; name: string }) {
  return (
    <>
      {/* Outermost first: the rings are kept from the centre outwards. */}
      <PaletteRings colors={[...poster.rings].reverse()} radii={RINGS.poster} at={POSTER_RINGS_AT} />
      {/* The poster's button names the app: the pill isn't read twice. */}
      <View
        style={[styles.pill, { backgroundColor: poster.chip }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Text variant="badge" style={{ color: poster.chipInk }} numberOfLines={1}>
          {name}
        </Text>
      </View>
    </>
  );
}

/** The Set up poster: the template's own poster with "Set up" where the figure goes; it opens the template's setup. */
function SetUpCard({ setUp }: { setUp: SetUpPoster }) {
  const poster = lookOf(setUp.templateSlug).poster;
  return (
    // The first-open tour points at it beside To-do's poster (round 93).
    <TourSpot name={SET_UP_SLUG}>
      <PressableScale
        onPress={setUp.onPress}
        scale={POSTER_PRESS}
        accessibilityRole="button"
        accessibilityLabel={SET_UP.label(setUp.name)}
        accessibilityHint={SET_UP.hint}
        style={[styles.poster, { backgroundColor: poster.bg }]}
        testID="home-poster-setup"
      >
        <PosterFace poster={poster} name={setUp.name} />
        <View style={styles.figureBox}>
          <Text variant="hero" style={{ color: poster.ink }} numberOfLines={1}>
            {SET_UP.figure}
          </Text>
        </View>
      </PressableScale>
    </TourSpot>
  );
}

/** The last tile: the soft grey, "Templates" over "Ready-made apps", a chevron disc at its foot. */
function TemplatesTile({ ink, onPress }: { ink: ShelfInk; onPress: () => void }) {
  return (
    <PressableScale
      onPress={onPress}
      scale={POSTER_PRESS}
      accessibilityRole="button"
      accessibilityLabel="Templates, ready-made apps"
      style={[styles.poster, styles.tile, { backgroundColor: ink.surface }]}
      testID="home-templates-tile"
    >
      <Text style={[styles.tileTitle, { color: ink.ink }]} numberOfLines={1}>
        {TEMPLATES_TILE.title}
      </Text>
      <Text variant="meta" style={[styles.tileSub, { color: ink.ink3 }]} numberOfLines={1}>
        {TEMPLATES_TILE.sub}
      </Text>
      <View style={[styles.tileGo, { backgroundColor: ink.surface2 }]}>
        <Glyph name="chevron" size={TILE_DISC.glyph} color={ink.ink} />
      </View>
    </PressableScale>
  );
}

export type ShelfProps = {
  /** The apps, in the person's order; null while they're read (a poster's block stands in). */
  apps: readonly ShelfApp[] | null;
  /** A template still to set up: its Set up poster leads the shelf. */
  setUp?: SetUpPoster | null;
  /** The apps' figures are still being read. */
  waiting: boolean;
  /** A poster: the app's page. */
  onOpen: (slug: string) => void;
  /** The Templates tile: the Templates page. */
  onTemplates: () => void;
};

export function Shelf({ apps, setUp = null, waiting, onOpen, onTemplates }: ShelfProps) {
  const ink = useShelfInk();
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const scroll = useRef<ScrollView>(null);
  const [at, setAt] = useState(0);
  // The Set up poster, one poster per app (one block while the apps are read), then the Templates tile.
  const posters = (setUp ? 1 : 0) + (apps?.length ?? (apps ? 0 : 1));
  const widths = useMemo(() => [...Array.from({ length: posters }, () => SHELF.poster), SHELF.tile], [posters]);
  const offsets = useMemo(() => shelfOffsets(widths, width), [widths, width]);
  const setUpName = setUp?.name;
  const names = useMemo(
    () => [...(setUpName ? [setUpName] : []), ...(apps ?? []).map((a) => a.name), TEMPLATES_TILE.title],
    [setUpName, apps],
  );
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
  // A capture decided for an app: the shelf glides to its poster.
  const glide = useHomeStore((s) => s.glide);
  const glideTo = useRef<(slug: string) => void>(() => {});
  useEffect(() => {
    glideTo.current = (slug: string) => {
      // The Set up poster leads the row: the apps' posters come after it.
      const found = apps?.findIndex((a) => a.slug === slug) ?? -1;
      const i = setUp && slug === SET_UP_SLUG ? 0 : found < 0 ? -1 : found + (setUp ? 1 : 0);
      if (i >= 0) go(i);
    };
  });
  // A shelf drawn for the glide (Home came back to the Shelf for it) takes it too; one drawn later doesn't.
  const glided = useRef<number | null>(null);
  useEffect(() => {
    const first = glided.current === null;
    if (!glide || glide.seq === glided.current) {
      glided.current = glide?.seq ?? 0;
      return;
    }
    glided.current = glide.seq;
    if (first && Date.now() - glide.at > GLIDE_FRESH_MS) return;
    // After the frame that lays the row out, so its offsets are there to glide to.
    const frame = requestAnimationFrame(() => glideTo.current(glide.slug));
    return () => cancelAnimationFrame(frame);
  }, [glide]);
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
        {setUp ? <SetUpCard setUp={setUp} /> : null}
        {apps ? (
          apps.map((app) => <PosterCard key={app.slug} app={app} waiting={waiting} onOpen={onOpen} />)
        ) : (
          <Skeleton width={SHELF.poster} height={SHELF.height} radius={SHELF.radius} testID="home-shelf-loading" />
        )}
        <TemplatesTile ink={ink} onPress={onTemplates} />
      </ScrollView>
      {/* One dot a poster and the tile's; with only the tile there is nothing to move between. */}
      {posters > 0 && apps ? (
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

// The pill's centre sits 34 under the poster's top, level with the "+" disc's (16 + 36 / 2).
const PILL_TOP = SHELF.pad + 8;

const styles = StyleSheet.create({
  // `.shelf`: 16 over the posters, 6 under, the page's 20 gutter, 12 between.
  row: { gap: SHELF.gap, paddingTop: SHELF.top, paddingBottom: SHELF.bottom, paddingHorizontal: SHELF.gutter },
  // A poster and its "+" over it.
  slot: { width: SHELF.poster, height: SHELF.height },
  // `.poster`: 209 by 297, radius 20, 16 in; its rings are cut to it.
  poster: {
    width: SHELF.poster,
    height: SHELF.height,
    padding: SHELF.pad,
    borderRadius: SHELF.radius,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  // `.po-nm` (round 67, Dark): 20 high, 2 by 8 in, fully round, 24 under the top.
  pill: {
    position: "absolute",
    top: PILL_TOP,
    left: SHELF.pad,
    maxWidth: SHELF.poster - 2 * SHELF.pad - PLUS_DISC.size - 8,
    height: 20,
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: 10,
    justifyContent: "center",
  },
  // `.po-big` and `.po-lbl` at the foot, on its 16 padding.
  figureBox: { marginTop: "auto" },
  // While the figure is read: a block where it goes, white at 20% on the poster.
  figureWait: { width: 120, height: 46, borderRadius: 10, backgroundColor: ON_POSTER.waiting },
  // `.po-lbl`: 16/22 SemiBold, 4 under the figure.
  label: { fontFamily: FONTS.semibold, fontSize: 16, lineHeight: 22, marginTop: 4 },
  // Round 60's "+": 36 round on the chip's colour, 16 in from the top and the right.
  plus: {
    position: "absolute",
    top: PLUS_DISC.inset,
    right: PLUS_DISC.inset,
    width: PLUS_DISC.size,
    height: PLUS_DISC.size,
    borderRadius: PLUS_DISC.size / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  plusWaiting: { opacity: 0.5 },
  // `.tpl-tile`: 163 wide, the soft grey, 23 over its words, 16 at its sides and foot.
  tile: { width: SHELF.tile, paddingTop: 23 },
  tileTitle: { fontFamily: FONTS.semibold, fontSize: 16, lineHeight: 22 },
  tileSub: { marginTop: 2 },
  tileGo: {
    position: "absolute",
    right: TILE_DISC.inset,
    bottom: TILE_DISC.inset,
    width: TILE_DISC.size,
    height: TILE_DISC.size,
    borderRadius: TILE_DISC.size / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  // `.shf-dots`: 6 under the shelf; each dot's button 28 high, 3 in at its sides.
  dots: { flexDirection: "row", justifyContent: "center", paddingTop: 6 },
  dotHit: { height: 28, paddingHorizontal: 3, alignItems: "center", justifyContent: "center" },
  // 6 round; the poster in view 16 wide in the brand's blue.
  dot: { width: 6, height: 6, borderRadius: 3 },
  dotOn: { width: 16 },
});
