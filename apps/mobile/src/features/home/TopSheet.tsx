// Home's top sheet: the light half of the screen. The day at the top left ("Tuesday" large over "20 October") with the
// wordmark level with it on the right, the app's glance (its first figure cards and the card that pictures them, drawn
// by the app page's own views from the same data; features/home/today.ts picks them, renderer/glance.ts flattens them),
// and "Open <app>" at its foot (the selected app full screen). Its bottom corners round off into the dark band below.
//
// The sheet is as tall as its glance, animated as the selected app changes, up to HOME_SHEET_CAP of the screen; past
// that the glance scrolls inside it (features/home/layout.ts). Home can hold it taller (`floor`), so a short Today card
// still ends just over the orb: a capped glance takes the extra first, the rest opens above "Open <app>", which stays
// at the foot. Pulled up past its end, the glance opens the app page as "Open <app>" does, and the sheet's white grows down
// over the band as the page fades in over it (`grow`, HomeScreen).
// Where the glance was scrolled to is kept per app (store/home.ts `useScrollAnchors`), so the page opens there.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from "react-native";
import Animated, {
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";

import { parsePageFilters } from "@storelah/shared/records/filters";
import { activeTheme } from "@storelah/shared/theme/palettes";

import { useOverviewData } from "@/lib/api/queries/data";
import type { AppBundle } from "@/lib/api/queries/apps";
import { cardNode } from "@/renderer/Renderer";
import { GlanceContext } from "@/renderer/glance";
import { useScrollAnchors, type ScrollAnchor } from "@/store/home";
import { Banner } from "@/ui/Banner";
import { Wordmark } from "@/ui/BrandMarks";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/Icon";
import { EASE_IN_OUT, FADE_IN } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { AppThemeProvider, COLORS, FONTS, GLANCE, HOME, RADII, SPACE } from "@/ui/tokens";

import { anchorAt, glanceHeight, glanceScrolls, offsetOf, sheetFill, type CardBox } from "./layout";
import { glanceComponents, homeDate } from "./today";

/** The wordmark's drawn height. */
const WORDMARK_H = 20;
/** The weekday's line: large and heavy, the sheet's title. */
const WEEKDAY_LINE = 40;
/** The day and month's line under it. */
const DAY_LINE = 24;

const NO_FILTERS: readonly string[] = [];

/**
 * The sheet's spacing, from the tokens: its inset at the sides (SHEET_INSET), one step between its rows (the date, each
 * glance card, "Open <app>": GLANCE.stack), and "Open <app>" as far from the rounded foot as from the sides.
 */
const SHEET_INSET = SPACE.md;
const GLANCE_TOP = GLANCE.stack;
const MORE_TOP = GLANCE.stack;
const SHEET_FOOT = SPACE.md;
/** "Open <app>": a full-width button as tall and as grey as a glance card, so it reads as the sheet's last card. */
const MORE_HEIGHT = 88;
/** The header's height before it is measured: the weekday's and the date's lines (the wordmark sits beside them). */
const HEADER_GUESS = SPACE.xs + WEEKDAY_LINE + DAY_LINE;
/** The sheet's bottom corners (the design's 36 pt). */
const SHEET_RADIUS = 36;
/** How the sheet takes a new app's height: a morph on screen, so ease-in-out. */
const RESIZE = { duration: 280, easing: EASE_IN_OUT };

/** Overscroll past the glance's end (pt) that counts as a full pull, and the pull that opens the app on release. */
export const PULL_RANGE = 120;
export const PULL_OPEN = 56;

type Props = {
  /** The selected app's bundle; undefined while it loads. */
  bundle: AppBundle | undefined;
  /** The selected app's name, for "Open <app>" (known from the apps list before its bundle loads). */
  appName: string | null;
  /** Opens the app page ("Open <app>", or the glance pulled up past its end). */
  onOpen: (() => void) | null;
  /** The day to show (the server's), YYYY-MM-DD. */
  today: string;
  /** In place of the glance: no apps yet (the starters), or a failure. */
  children?: ReactNode;
  /** The sheet's own height for its content (pt, `floor` aside), once known and on each change: Home fits Today under it. */
  onHeight?: (height: number) => void;
  /**
   * The least the sheet is tall (pt), from the band under it (HomeScreen, sheetFloor): above its own height the glance
   * and then the space above "Open <app>" take the rest. Its own height (onHeight) never counts it.
   */
  floor?: number;
  /** How far the glance is pulled up past its end, 0..1 of PULL_RANGE (written here, on the UI thread). */
  pull: SharedValue<number>;
  /**
   * The pull as it was when the finger let go past the threshold (0 otherwise), kept on the UI thread from that frame:
   * the glance springs back while the page is still on its way, and the white must not go back with it.
   */
  latch: SharedValue<number>;
  /** How far the sheet has grown into the app page, 0..1: its white runs down to the foot of the screen. */
  grow: SharedValue<number>;
  /**
   * How far Home is through leaving for the app page, 0..1 (0 when it is not): the sheet's own content fades out in the
   * first half, so it never sits on the page fading in over it.
   */
  leave: SharedValue<number>;
};

export function TopSheet({
  bundle,
  appName,
  onOpen,
  today,
  children,
  onHeight,
  floor = 0,
  pull,
  latch,
  grow,
  leave,
}: Props) {
  const { top } = useSafeAreaInsets();
  const { height: screen } = useWindowDimensions();
  const reduced = useReducedMotion();
  const date = homeDate(today);
  const slug = bundle?.app.slug;

  // The sheet's own parts, measured (they grow with the text size), and the glance's content.
  const [headerH, setHeaderH] = useState(HEADER_GUESS);
  const [content, setContent] = useState(0);
  // "Open <app>" shows under an app's glance; the starters or a failure in its place have their own ways on.
  const more = !!onOpen && !children;
  const [moreH, setMoreH] = useState(MORE_HEIGHT);
  const chrome = top + headerH + GLANCE_TOP + (more ? MORE_TOP + moreH : 0) + SHEET_FOOT;
  const natural = chrome + glanceHeight(content, chrome, screen);
  const { glance: target, spare } = sheetFill(content, chrome, screen, floor);
  const scrolls = glanceScrolls(content, target);
  const sheetH = chrome + target + spare;

  // The glance's height on screen: its content's at first (no height set), then each new height animated to.
  const shown = useSharedValue(-1);
  useEffect(() => {
    if (content <= 0) return;
    const first = shown.get() < 0;
    shown.set(first || reduced ? target : withTiming(target, RESIZE));
  }, [content, target, reduced, shown]);
  const glanceStyle = useAnimatedStyle(() => (shown.get() < 0 ? {} : { height: shown.get() }));
  // The space above "Open <app>", eased with the glance as the band under the sheet changes.
  const spared = useSharedValue(-1);
  useEffect(() => {
    if (content <= 0) return;
    const first = spared.get() < 0;
    spared.set(first || reduced ? spare : withTiming(spare, RESIZE));
  }, [content, spare, reduced, spared]);
  const spareStyle = useAnimatedStyle(() => ({ height: Math.max(0, spared.get()) }));
  useEffect(() => {
    if (content > 0) onHeight?.(natural);
  }, [content, natural, onHeight]);

  // The white that grows down over the band as the sheet becomes the app page: the sheet's own shape, as tall as the
  // screen, resting behind it with its foot at the sheet's foot, slid down by `grow`.
  const reach = Math.max(0, screen - sheetH);
  const growStyle = useAnimatedStyle(() => ({ transform: [{ translateY: grow.get() * reach }] }));
  const contentStyle = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - leave.get() * 2) }));

  // ---- where the glance is scrolled to, kept per app -------------------------------------------------------------
  const scroll = useAnimatedRef<Animated.ScrollView>();
  const boxes = useRef(new Map<string, CardBox>());
  const [laidOut, setLaidOut] = useState(0);
  const onBox = useCallback((box: CardBox) => {
    const was = boxes.current.get(box.id);
    if (was && was.y === box.y && was.height === box.height) return;
    boxes.current.set(box.id, box);
    setLaidOut((n) => n + 1);
  }, []);
  const setAnchor = useScrollAnchors((s) => s.setAnchor);
  const anchor = useScrollAnchors((s) => (slug ? s.anchors[slug] : undefined));
  /** The anchor this sheet wrote itself: it is where the glance already is. */
  const own = useRef<{ slug: string; anchor: ScrollAnchor | undefined } | null>(null);
  const maxScroll = Math.max(0, content - target);
  useEffect(() => {
    boxes.current.clear();
  }, [slug]);
  useEffect(() => {
    if (!slug || (own.current?.slug === slug && own.current.anchor === anchor)) return;
    // Another app's offset is never kept: an app with no anchor starts at the top of its glance.
    const y = anchor ? offsetOf([...boxes.current.values()], anchor) : 0;
    if (y != null) scroll.current?.scrollTo({ y: Math.min(y, maxScroll), animated: false });
  }, [slug, anchor, laidOut, maxScroll, scroll]);
  const save = useCallback(
    (y: number) => {
      if (!slug) return;
      const at = y <= 1 ? null : anchorAt([...boxes.current.values()], y);
      own.current = { slug, anchor: at ?? undefined };
      setAnchor(slug, at);
    },
    [slug, setAnchor],
  );

  // ---- pulled up past its end, the glance opens the app ----------------------------------------------------------
  const expandable = !!onOpen && !!bundle && !children;
  const open = useCallback(() => {
    haptic.light();
    onOpen?.();
  }, [onOpen]);
  const dragging = useSharedValue(false);
  const onScroll = useAnimatedScrollHandler(
    {
      onScroll: (e) => {
        const end = Math.max(0, e.contentSize.height - e.layoutMeasurement.height);
        const over = e.contentOffset.y - end;
        pull.set(expandable && over > 0 ? Math.min(1, over / PULL_RANGE) : 0);
      },
      onBeginDrag: () => {
        dragging.set(true);
      },
      onEndDrag: (e) => {
        dragging.set(false);
        const end = Math.max(0, e.contentSize.height - e.layoutMeasurement.height);
        const y = e.contentOffset.y;
        if (expandable && y - end >= PULL_OPEN) {
          latch.set(pull.get());
          scheduleOnRN(open);
        }
        scheduleOnRN(save, Math.max(0, Math.min(end, y)));
      },
      onMomentumEnd: (e) => {
        const end = Math.max(0, e.contentSize.height - e.layoutMeasurement.height);
        scheduleOnRN(save, Math.max(0, Math.min(end, e.contentOffset.y)));
      },
    },
    [expandable, open, save],
  );
  // The pull catching its threshold under the finger: felt once, as it happens (release then opens the app).
  useAnimatedReaction(
    () => dragging.get() && pull.get() * PULL_RANGE >= PULL_OPEN,
    (armed, was) => {
      if (armed && was === false) scheduleOnRN(haptic.selection);
    },
  );

  const onContent = useCallback((e: LayoutChangeEvent) => setContent(e.nativeEvent.layout.height), []);

  return (
    <View style={[styles.sheet, { paddingTop: top }]} testID="home-sheet">
      <Animated.View pointerEvents="none" style={[styles.grow, { height: screen }, growStyle]} />
      <Animated.View style={contentStyle}>
        <View style={styles.header} onLayout={(e) => setHeaderH(e.nativeEvent.layout.height)}>
          <View accessible accessibilityLabel={`${date.weekday}, ${date.date}`} style={styles.date} testID="home-date">
            <Text style={styles.weekday} numberOfLines={1}>
              {date.weekday}
            </Text>
            <Text tone="ink3" style={styles.day} numberOfLines={1}>
              {date.date}
            </Text>
          </View>
          <View style={styles.wordmark}>
            <Wordmark height={WORDMARK_H} testID="home-wordmark" />
          </View>
        </View>
        <Animated.View style={[styles.tiles, glanceStyle]}>
          <Animated.ScrollView
            ref={scroll}
            testID="home-glance"
            onScroll={onScroll}
            scrollEventThrottle={16}
            // Scrolls past the cap; below it still gives under the finger, so a pull up can open the app.
            alwaysBounceVertical={expandable}
            showsVerticalScrollIndicator={scrolls}
            contentInsetAdjustmentBehavior="never"
            style={styles.glance}
          >
            <View onLayout={onContent} testID="home-glance-content">
              {children ?? (bundle ? <Glance bundle={bundle} onBox={onBox} /> : <GlanceLoading />)}
            </View>
          </Animated.ScrollView>
          {scrolls ? <View pointerEvents="none" style={styles.edge} testID="home-glance-edge" /> : null}
        </Animated.View>
        <Animated.View style={spareStyle} testID="home-sheet-spare" />
        {more && onOpen ? (
          <View style={styles.moreSlot} onLayout={(e) => setMoreH(e.nativeEvent.layout.height)}>
            <PressableScale
              onPress={onOpen}
              accessibilityRole="button"
              accessibilityLabel={appName ? `Open ${appName}` : "Open"}
              accessibilityHint="Shows the app full screen"
              style={styles.more}
              testID="home-open"
            >
              <Text tone="ink" style={styles.moreText} numberOfLines={1}>
                {appName ? `Open ${appName}` : "Open"}
              </Text>
              <Icon name="chevronRight" size={18} tone="ink" strokeWidth={1.7} />
            </PressableScale>
          </View>
        ) : null}
      </Animated.View>
    </View>
  );
}

/** The app's glance cards, from the Overview's batch query (one request answers every card). */
function Glance({ bundle, onBox }: { bundle: AppBundle; onBox: (box: CardBox) => void }) {
  const shown = useMemo(() => glanceComponents(bundle.components), [bundle.components]);
  const query = useOverviewData(bundle.app.slug, NO_FILTERS, { enabled: shown.length > 0 });
  const byKey = useMemo(() => new Map(bundle.collections.map((c) => [c.key, c])), [bundle.collections]);
  const current = useMemo(() => parsePageFilters([], bundle.collections), [bundle.collections]);
  const theme = useMemo(() => activeTheme(bundle.app), [bundle.app]);
  if (shown.length === 0) {
    return (
      <Text tone="ink3" style={styles.nothing}>
        Nothing to show at a glance yet.
      </Text>
    );
  }
  // As the Overview does (Renderer): only a glance with nothing to show says the read failed, with a way to retry.
  if (query.error && !query.data) {
    return (
      <Banner
        tone="bad"
        testID="home-glance-error"
        title="These cards did not load"
        message="Check your connection, then try again."
        action={{ label: "Try Again", onPress: () => void query.refetch() }}
      />
    );
  }
  const env = {
    bundle,
    overview: query.data,
    stale: query.isPlaceholderData,
    current,
    byKey,
    f: NO_FILTERS,
    colors: theme?.chart,
  };
  return (
    <AppThemeProvider theme={theme}>
      <GlanceContext.Provider value>
        <Animated.View key={bundle.app.slug} entering={FADE_IN} style={styles.stack}>
          {shown.map((comp) => (
            <View
              key={comp.id}
              testID={`home-glance-${comp.type}`}
              onLayout={(e) => onBox({ id: comp.id, y: e.nativeEvent.layout.y, height: e.nativeEvent.layout.height })}
            >
              {cardNode(comp, env)}
            </View>
          ))}
        </Animated.View>
      </GlanceContext.Provider>
    </AppThemeProvider>
  );
}

function GlanceLoading() {
  return (
    <View style={styles.stack} testID="home-glance-loading">
      <Skeleton height={98} radius={RADII.lg} />
      <Skeleton height={184} radius={RADII.lg} />
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    paddingHorizontal: SHEET_INSET,
    paddingBottom: SHEET_FOOT,
    backgroundColor: COLORS.bg,
    borderBottomLeftRadius: SHEET_RADIUS,
    borderBottomRightRadius: SHEET_RADIUS,
    borderCurve: "continuous",
  },
  grow: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: COLORS.bg,
    borderBottomLeftRadius: SHEET_RADIUS,
    borderBottomRightRadius: SHEET_RADIUS,
    borderCurve: "continuous",
  },
  // The day on the left; the wordmark on the right, centred on the weekday's line.
  header: { paddingTop: SPACE.xs, flexDirection: "row", alignItems: "flex-start", gap: SPACE.md },
  date: { flex: 1, minWidth: 0 },
  wordmark: { minHeight: WEEKDAY_LINE, justifyContent: "center" },
  tiles: { marginTop: GLANCE_TOP },
  // The cards' rounded corners stay whole at the glance's edges: it clips only what scrolls past them.
  glance: { overflow: "hidden", borderRadius: RADII.lg, borderCurve: "continuous" },
  edge: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: SPACE.md,
    experimental_backgroundImage: HOME.sheetEdge,
  },
  stack: { gap: GLANCE.stack },
  nothing: { paddingVertical: SPACE.lg, textAlign: "center" },
  // Geist's heaviest embedded weight; 34 pt, the system's large title.
  weekday: { fontFamily: FONTS.semibold, fontSize: 34, lineHeight: WEEKDAY_LINE, letterSpacing: -0.8 },
  day: { fontSize: 18, lineHeight: DAY_LINE },
  moreSlot: { marginTop: MORE_TOP },
  more: {
    minHeight: MORE_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SPACE.sm,
    paddingHorizontal: SPACE.md,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    backgroundColor: COLORS.surface,
  },
  moreText: { flexShrink: 1, fontSize: 17, lineHeight: 22 },
});
