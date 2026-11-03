// Home's top sheet: the light half of the screen. The day at the top left ("Tuesday" large over "20 October") with the
// wordmark level with it on the right, the app's glance (its first figure cards and the card that pictures them, drawn
// by the app page's own views from the same data; features/home/today.ts picks them, renderer/glance.ts flattens them),
// and "Open ›" at its foot (the selected app full screen; the switcher under the sheet names it). Its bottom corners round off into the dark band below.
//
// The sheet is as tall as its glance, "Open ›" right under the cards, up to sheetHeight (features/home/layout.ts): past
// that the glance takes what the date and "Open ›" leave it and scrolls inside it. Where the glance was scrolled to is
// kept per app (store/home.ts `useScrollAnchors`), so it opens there again.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from "react-native";
import Animated, {
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";

import { parsePageFilters } from "@storelah/shared/records/filters";
import { activeTheme } from "@storelah/shared/theme/palettes";

import { useAppBundle, type AppBundle } from "@/lib/api/queries/apps";
import { useOverviewData } from "@/lib/api/queries/data";
import { cardNode } from "@/renderer/Renderer";
import { GlanceContext } from "@/renderer/glance";
import { useScrollAnchors, type ScrollAnchor } from "@/store/home";
import { Banner } from "@/ui/Banner";
import { Wordmark } from "@/ui/BrandMarks";
import { Icon } from "@/ui/Icon";
import { FADE_IN } from "@/ui/motion";
import { Pager } from "@/ui/Pager";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { AppThemeProvider, COLORS, GLANCE, HOME, RADII, SPACE } from "@/ui/tokens";

import {
  anchorAt,
  glanceScrolls,
  offsetOf,
  SHEET_HEADER,
  SHEET_HEADER_HEIGHT,
  sheetHeight,
  type CardBox,
} from "./layout";
import { glanceComponents, homeDate } from "./today";

/** The wordmark's drawn height. */
const WORDMARK_H = 16;

const NO_FILTERS: readonly string[] = [];

/**
 * The sheet's spacing, from the tokens: its inset at the sides (SHEET_INSET), one step between the date and the glance
 * and between its cards (GLANCE.stack), and the same room (GLANCE.around) above "Open <app>" and under it to the
 * sheet's rounded foot.
 */
const SHEET_INSET = SPACE.md;
const SHEET_FOOT = GLANCE.around;
/** "Open <app>": a full-width button as grey as a glance card, at the 44 pt touch height. */
const MORE_HEIGHT = 44;
/** The sheet's bottom corners (the design's 36 pt). */
const SHEET_RADIUS = 36;

type Props = {
  /** The person's apps: the sheet's cards page through them. */
  apps: readonly { slug: string }[];
  /** The selected app in `apps`. */
  index: number;
  /** A swipe landed on another app. */
  onSwipe: (index: number) => void;
  /** The selected app's bundle; undefined while it loads. */
  bundle: AppBundle | undefined;
  /** The selected app's name, for "Open <app>" (known from the apps list before its bundle loads). */
  appName: string | null;
  /** Opens the app page ("Open <app>"). */
  onOpen: (() => void) | null;
  /** The day to show (the server's), YYYY-MM-DD. */
  today: string;
  /** In place of the glance: no apps yet (the starters), or a failure. */
  children?: ReactNode;
  /**
   * How far Home is through leaving for the app page, 0..1 (0 when it is not): the sheet's own content fades out in the
   * first half, so it never sits on the page fading in over it.
   */
  leave: SharedValue<number>;
  /** The sheet's height as laid out (pt): the band under it takes the rest of the screen. */
  onHeight?: (height: number) => void;
};

export function TopSheet({ apps, index, onSwipe, bundle, appName, onOpen, today, children, leave, onHeight }: Props) {
  const { top } = useSafeAreaInsets();
  const { height: screen } = useWindowDimensions();
  const date = homeDate(today);
  const slug = bundle?.app.slug;

  // The glance's box (what the date and "Open <app>" leave it) and its content's height: past the box, it scrolls.
  const [box, setBox] = useState(0);
  const [content, setContent] = useState(0);
  const scrolls = box > 0 && glanceScrolls(content, box);
  // "Open <app>" shows under an app's glance; the starters or a failure in its place have their own ways on.
  const more = !!onOpen && !children;
  const contentStyle = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - leave.get() * 2) }));

  // ---- where the glance is scrolled to, kept per app -------------------------------------------------------------
  const scroll = useAnimatedRef<Animated.ScrollView>();
  const boxes = useRef(new Map<string, CardBox>());
  const [laidOut, setLaidOut] = useState(0);
  const onBox = useCallback((card: CardBox) => {
    const was = boxes.current.get(card.id);
    if (was && was.y === card.y && was.height === card.height) return;
    boxes.current.set(card.id, card);
    setLaidOut((n) => n + 1);
  }, []);
  const setAnchor = useScrollAnchors((s) => s.setAnchor);
  const anchor = useScrollAnchors((s) => (slug ? s.anchors[slug] : undefined));
  /** The anchor this sheet wrote itself: it is where the glance already is. */
  const own = useRef<{ slug: string; anchor: ScrollAnchor | undefined } | null>(null);
  const maxScroll = Math.max(0, content - box);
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
  const onScroll = useAnimatedScrollHandler(
    {
      onEndDrag: (e) => {
        const end = Math.max(0, e.contentSize.height - e.layoutMeasurement.height);
        scheduleOnRN(save, Math.max(0, Math.min(end, e.contentOffset.y)));
      },
      onMomentumEnd: (e) => {
        const end = Math.max(0, e.contentSize.height - e.layoutMeasurement.height);
        scheduleOnRN(save, Math.max(0, Math.min(end, e.contentOffset.y)));
      },
    },
    [save],
  );

  const onGlance = useCallback((e: LayoutChangeEvent) => setBox(e.nativeEvent.layout.height), []);
  const onContent = useCallback((e: LayoutChangeEvent) => setContent(e.nativeEvent.layout.height), []);
  const onSheet = useCallback((e: LayoutChangeEvent) => onHeight?.(e.nativeEvent.layout.height), [onHeight]);

  return (
    <View
      style={[styles.sheet, { paddingTop: top, maxHeight: sheetHeight(screen) }]}
      onLayout={onSheet}
      testID="home-sheet"
    >
      <Animated.View style={[styles.body, contentStyle]}>
        <View style={styles.header}>
          <View accessible accessibilityLabel={`${date.weekday}, ${date.date}`} style={styles.date} testID="home-date">
            <Text variant="display" accessibilityRole="none" numberOfLines={1}>
              {date.weekday}
            </Text>
            <Text tone="ink3" numberOfLines={1}>
              {date.date}
            </Text>
          </View>
          <View style={styles.wordmark}>
            <Wordmark height={WORDMARK_H} testID="home-wordmark" />
          </View>
        </View>
        <View style={styles.tiles} onLayout={onGlance} testID="home-glance-box">
          <Animated.ScrollView
            ref={scroll}
            testID="home-glance"
            onScroll={onScroll}
            scrollEventThrottle={16}
            scrollEnabled={scrolls}
            showsVerticalScrollIndicator={scrolls}
            contentInsetAdjustmentBehavior="never"
            style={styles.glance}
          >
            <View onLayout={onContent} testID="home-glance-content">
              {children ??
                (apps.length > 0 ? (
                  <Pager
                    testID="home-pager"
                    count={apps.length}
                    index={index}
                    onSwipe={onSwipe}
                    renderPage={(at, { near, height }) =>
                      near ? (
                        <GlancePage slug={apps[at].slug} onBox={at === index ? onBox : NO_BOX} />
                      ) : (
                        <View style={{ height }} />
                      )
                    }
                  />
                ) : (
                  <GlanceLoading />
                ))}
            </View>
          </Animated.ScrollView>
          {scrolls ? <View pointerEvents="none" style={styles.edge} testID="home-glance-edge" /> : null}
        </View>
        {more && onOpen ? (
          <PressableScale
            onPress={onOpen}
            accessibilityRole="button"
            accessibilityLabel={appName ? `Open ${appName}` : "Open"}
            accessibilityHint="Shows the app full screen"
            style={styles.more}
            testID="home-open"
          >
            {/* "Open" alone: the switcher under the sheet already names the app (VoiceOver still hears it). */}
            <Text variant="heading" accessibilityRole="none" style={styles.moreText} numberOfLines={1}>
              Open
            </Text>
            <Icon name="chevronRight" size={18} tone="ink" strokeWidth={1.7} />
          </PressableScale>
        ) : null}
      </Animated.View>
    </View>
  );
}

/** One app's page of the sheet. */
function GlancePage({ slug, onBox }: { slug: string; onBox: (box: CardBox) => void }) {
  const { data } = useAppBundle(slug);
  return data ? <Glance bundle={data} onBox={onBox} /> : <GlanceLoading />;
}

const NO_BOX = () => {};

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
  // The date and the glance one step (GLANCE.stack) apart, "Open <app>" GLANCE.around under the glance; capped, the
  // glance gives way and takes what the others leave.
  body: { flexShrink: 1, gap: GLANCE.stack },
  // The day on the left; the wordmark on the right, centred on the weekday's line. At the default text size it is
  // SHEET_HEADER_HEIGHT tall, so the glance starts at SHEET_GLANCE_TOP, where an app page anchors its card; under
  // Dynamic Type the date's lines grow it.
  header: {
    minHeight: SHEET_HEADER_HEIGHT,
    paddingTop: SHEET_HEADER.padTop,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACE.md,
  },
  date: { flex: 1, minWidth: 0 },
  wordmark: { minHeight: SHEET_HEADER.weekday, justifyContent: "center" },
  tiles: { flexShrink: 1, minHeight: 0 },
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
  more: {
    marginTop: GLANCE.around - GLANCE.stack,
    height: MORE_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SPACE.xs,
    paddingHorizontal: SPACE.md,
    borderRadius: RADII.md,
    borderCurve: "continuous",
    backgroundColor: COLORS.surface,
  },
  moreText: { flexShrink: 1 },
});
