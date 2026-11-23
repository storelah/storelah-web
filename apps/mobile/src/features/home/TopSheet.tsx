// Home's app half (the Templates board's homeInner, `.hsheet`): the app's name as a Large Title with ‹ › beside it, the
// apps' cards on the one sideways Pager with each page its own height, then the dots and the "Open" pill. No date line.
//
// With an app, the pager starts on Home's apps page (the board's appsGrid, ./AppsPage.tsx), where Home opens: the
// storelah wordmark where the name goes, on the title's baseline, and one round button to the next page; Messages on a
// light grey panel, then each app as a card and the Add tile; a dot of its own first in the dots, and no "Open". The header (and
// the status bar's strip above it) sits on the panel's grey there, fading to the page's white as the pager slides to the
// first app and back as it returns (`poc.html` .hsheet, paintDock's --hpf); the pager and the dots stay on the white,
// so the apps page's own panel carries the grey on under the header to its rounded foot. The pager ends at the last
// app. The header is as tall on every page.
//
// A page is one app's cards, drawn by the app page's own views from the same data. features/home/today.ts picks them,
// and renderer/glance.ts draws them flatter. Only the pages by the one on show are drawn. A swipe on the pager moves one
// app; ‹ ›, a dot or a capture landing elsewhere glides there, and only ‹ › and the dots slide the name in.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { parsePageFilters } from "@storelah/shared/records/filters";
import { activeTheme } from "@storelah/shared/theme/palettes";

import { useAppBundle, type AppBundle } from "@/lib/api/queries/apps";
import { useOverviewData } from "@/lib/api/queries/data";
import { cardNode } from "@/renderer/Renderer";
import { GlanceContext, GlanceOpenContext } from "@/renderer/glance";
import { Banner } from "@/ui/Banner";
import { Wordmark } from "@/ui/BrandMarks";
import { Icon } from "@/ui/Icon";
import { EASE_PAGER, FADE_IN } from "@/ui/motion";
import { Pager, type PageInfo } from "@/ui/Pager";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import {
  AppThemeProvider,
  COLORS,
  FONTS,
  LookProvider,
  lookOf,
  RADII,
  SPACE,
  useUpNextInk,
  type UpNextInk,
} from "@/ui/tokens";

import { AppsPage } from "./AppsPage";
import { NameShine, useBinName } from "./BinFlight";
import { dotWindow, HOME_HEAD, MAX_DOTS, WORDMARK } from "./layout";
import { glanceComponents, homeSurface } from "./today";

const NO_FILTERS: readonly string[] = [];
/** The apps page's name, where an app's goes, and its dot's (`poc.html` HOME_NAME.apps). */
export const APPS_PAGE_NAME = "storelah";
/** The name's slide on ‹ › or a dot (`poc.html` homeGo). */
const SLIDE = { from: 28, duration: 200, easing: EASE_PAGER };

type SheetApp = { slug: string; name: string };

/**
 * Where a page is, in the pager's pages: the apps page (0), or an app (1 … n, `app` its index in the apps, the last
 * page past them clamped to the last app). With no apps there are no pages.
 */
export function pageOf(index: number, appCount: number): { kind: "apps" | "app"; app: number } {
  if (index <= 0 || appCount === 0) return { kind: "apps", app: -1 };
  return { kind: "app", app: Math.min(index, appCount) - 1 };
}

/**
 * How much of the apps page's grey the header keeps, 1 on the apps page to 0 a page on (`poc.html` --hpf), from where
 * the pager is in pages.
 */
export function panelShare(position: number): number {
  "worklet";
  return Math.max(0, Math.min(1, 1 - position));
}

type Props = {
  /** The person's apps: the cards page through them. */
  apps: readonly SheetApp[];
  /** The page in view: 0 the apps page, then each app of `apps` from 1 (pageOf). */
  index: number;
  /** Selects a page, from the pager, ‹ › or a dot. */
  onSelect: (index: number) => void;
  /** Opens the app page. */
  onOpen: (() => void) | null;
  /** In place of the cards: no apps yet (the starters), or a failure. */
  children?: ReactNode;
  /**
   * How far Home is through leaving for the app page, 0..1 (0 when it is not): the sheet's own content fades out in the
   * first half, so it never sits on the page fading in over it.
   */
  leave: SharedValue<number>;
  /** Where the pager is, in pages, with the finger (Pager `position`): Home's papers and the dock's fade follow it. */
  position?: SharedValue<number>;
  /** True while the pager is dragged or glides (Pager `moving`). */
  moving?: SharedValue<boolean>;
};

export function TopSheet({ apps, index, onSelect, onOpen, children, leave, position, moving }: Props) {
  const { top } = useSafeAreaInsets();
  const ink = useUpNextInk();
  // The apps page first, then the apps; none with no apps.
  const pages = apps.length > 0 ? apps.length + 1 : 0;
  const at = pageOf(index, apps.length);
  const app = at.kind === "app" ? apps[at.app] : undefined;
  const appsPage = pages > 0 && at.kind === "apps";
  const contentStyle = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - leave.get() * 2) }));
  // The apps page's grey behind the header, fading out as the pager slides on and back as it returns.
  const still = useSharedValue(index);
  useEffect(() => still.set(index), [still, index]);
  const ground = useAnimatedStyle(() => {
    const share = pages > 0 ? panelShare(position ? position.get() : still.get()) : 0;
    return { backgroundColor: interpolateColor(share, [0, 1], [COLORS.bg, ink.panel]) };
  }, [pages, ink.panel]);
  /** The last step by ‹ › or a dot, and which way: the name slides in from there. */
  const [slide, setSlide] = useState({ dir: 0, n: 0 });
  const step = (to: number) => {
    if (to === index || to < 0 || to >= pages) return;
    setSlide((s) => ({ dir: to > index ? 1 : -1, n: s.n + 1 }));
    onSelect(to);
  };
  // One function for every render, so a page is drawn again only when what it shows changes, never by the pager's own
  // updates as it settles.
  const renderPage = useCallback(
    (page: number, { near, height }: PageInfo) => {
      const which = pageOf(page, apps.length);
      return (
        <View style={which.kind === "apps" ? styles.appsPage : styles.page}>
          {!near ? (
            <View style={{ height }} />
          ) : which.kind === "apps" ? (
            <AppsPage appCount={apps.length} />
          ) : (
            <AppCards app={apps[which.app]} />
          )}
        </View>
      );
    },
    [apps],
  );
  return (
    <View style={styles.sheet} testID="home-sheet">
      <Animated.View style={[{ paddingTop: top + HOME_HEAD.belowStatusBar }, ground]} testID="home-head-ground">
        {/* The header's ground continues above it when the page is pulled down. */}
        <Animated.View pointerEvents="none" style={[styles.overscroll, ground]} />
        <Animated.View style={contentStyle}>
          <Header
            app={app}
            appsPage={appsPage}
            ink={ink}
            slide={slide}
            arrows={apps.length > 0}
            canBack={index > 0}
            canNext={index < pages - 1}
            onBack={() => step(index - 1)}
            onNext={() => step(index + 1)}
          />
        </Animated.View>
      </Animated.View>
      <Animated.View style={contentStyle}>
        {children ? (
          <View style={styles.inPlace}>{children}</View>
        ) : apps.length > 0 ? (
          <GlanceOpenContext.Provider value={onOpen}>
            <Pager
              testID="home-pager"
              count={pages}
              index={index}
              onSwipe={onSelect}
              position={position}
              moving={moving}
              renderPage={renderPage}
            />
          </GlanceOpenContext.Provider>
        ) : (
          <View style={styles.page}>
            <CardsLoading />
          </View>
        )}
        {!children && pages > 0 ? (
          <Foot apps={apps} index={index} onDot={step} onOpen={app ? onOpen : null} name={app?.name ?? ""} />
        ) : null}
      </Animated.View>
    </View>
  );
}

function Header({
  app,
  appsPage,
  ink,
  slide,
  arrows,
  canBack,
  canNext,
  onBack,
  onNext,
}: {
  app: SheetApp | undefined;
  /** On the apps page: the wordmark where the name goes, and one round button to the next page. */
  appsPage: boolean;
  ink: UpNextInk;
  slide: { dir: number; n: number };
  arrows: boolean;
  canBack: boolean;
  canNext: boolean;
  onBack: () => void;
  onNext: () => void;
}) {
  const reduced = useReducedMotion();
  const x = useSharedValue(0);
  const shown = useSharedValue(1);
  useEffect(() => {
    if (slide.dir === 0 || reduced) return;
    x.set(slide.dir * SLIDE.from);
    shown.set(0);
    x.set(withTiming(0, SLIDE));
    shown.set(withTiming(1, SLIDE));
  }, [slide, reduced, x, shown]);
  const nameStyle = useAnimatedStyle(() => ({ opacity: shown.get(), transform: [{ translateX: x.get() }] }));
  // A saved entry's paper ball lands in this name, which lights up as it does (BinFlight.tsx).
  const self = useRef<View>(null);
  useBinName(app?.slug ?? "", self);
  return (
    <View style={styles.head}>
      <View style={styles.top}>
        <Animated.View ref={self} collapsable={false} style={[styles.nameBox, nameStyle]}>
          {appsPage ? (
            <View style={styles.wordmark} testID="home-title">
              <Wordmark height={WORDMARK.height} testID="home-wordmark" />
            </View>
          ) : (
            <Text style={LARGE_TITLE} accessibilityRole="header" numberOfLines={1} testID="home-title">
              {app?.name ?? APPS_PAGE_NAME}
            </Text>
          )}
          {app ? <NameShine slug={app.slug} name={app.name} /> : null}
        </Animated.View>
        {arrows && appsPage ? (
          canNext ? (
            <Arrow icon="chevronRight" label="Next page" on onPress={onNext} testID="home-next" fill={ink.pill} />
          ) : null
        ) : arrows ? (
          <View style={styles.arrows} accessibilityRole="toolbar">
            <Arrow icon="back" label="Previous page" on={canBack} onPress={onBack} testID="home-prev" />
            <Arrow icon="chevronRight" label="Next page" on={canNext} onPress={onNext} testID="home-next" />
          </View>
        ) : null}
      </View>
    </View>
  );
}

function Arrow({
  icon,
  label,
  on,
  onPress,
  testID,
  fill,
}: {
  icon: "back" | "chevronRight";
  label: string;
  on: boolean;
  onPress: () => void;
  testID: string;
  /** The apps page's one button: white on the panel's grey. */
  fill?: string;
}) {
  return (
    <PressableScale
      onPress={onPress}
      disabled={!on}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !on }}
      style={[styles.arrow, fill ? { backgroundColor: fill } : null, !on && styles.arrowOff]}
      testID={testID}
    >
      <Icon name={icon} size={20} tone="ink" />
    </PressableScale>
  );
}

/** The dots, a page's way of saying where it is (the apps page's first, then one per app), and "Open ›". */
function Foot({
  apps,
  index,
  onDot,
  onOpen,
  name,
}: {
  apps: readonly SheetApp[];
  index: number;
  onDot: (index: number) => void;
  onOpen: (() => void) | null;
  name: string;
}) {
  // The apps page's dot, then one dot per app.
  const at = pageOf(index, apps.length);
  // The window of app dots stays by the page in view: the first app's on the apps page.
  const { from, to } = dotWindow(apps.length, Math.max(0, at.app), MAX_DOTS - 1);
  return (
    <View style={styles.foot}>
      <View style={styles.footSide} />
      <View style={styles.dots} accessibilityRole="tablist" testID="home-dots">
        <PressableScale
          onPress={() => onDot(0)}
          accessibilityRole="tab"
          accessibilityLabel={APPS_PAGE_NAME}
          accessibilityState={{ selected: at.kind === "apps" }}
          style={styles.dotHit}
          testID="home-apps-dot"
        >
          <View style={[styles.dot, at.kind === "apps" && styles.dotOn]} />
        </PressableScale>
        {apps.slice(from, to).map((a, i) => {
          const page = from + i + 1;
          return (
            <PressableScale
              key={a.slug}
              onPress={() => onDot(page)}
              accessibilityRole="tab"
              accessibilityLabel={a.name}
              accessibilityState={{ selected: page === index }}
              style={styles.dotHit}
              testID={`home-app-${a.slug}`}
            >
              <View style={[styles.dot, page === index && styles.dotOn]} />
            </PressableScale>
          );
        })}
      </View>
      <View style={styles.footSide}>
        {onOpen ? (
          <PressableScale
            onPress={onOpen}
            accessibilityRole="button"
            accessibilityLabel={`Open ${name}`}
            accessibilityHint="Shows the app full screen"
            style={styles.open}
            testID="home-open"
          >
            <Text style={styles.openWords} accessibilityRole="none" numberOfLines={1}>
              Open
            </Text>
            <Icon name="chevronRight" size={16} tone="ink2" />
          </PressableScale>
        ) : null}
      </View>
    </View>
  );
}

/** One app's page. */
function AppCards({ app }: { app: SheetApp }) {
  const { data, isError, refetch } = useAppBundle(app.slug);
  if (data) return <Cards bundle={data} />;
  if (!isError) return <CardsLoading />;
  return (
    <Banner
      tone="bad"
      testID="home-app-error"
      title={`${app.name} did not load`}
      message="Check your connection, then try again."
      action={{ label: "Try Again", onPress: () => void refetch() }}
    />
  );
}

/** The app's cards, from one batch query. An app with only Home's cards to read asks for those alone. */
function Cards({ bundle }: { bundle: AppBundle }) {
  const shown = useMemo(() => glanceComponents(bundle.components), [bundle.components]);
  const query = useOverviewData(bundle.app.slug, NO_FILTERS, {
    enabled: shown.length > 0,
    surface: homeSurface(bundle, shown),
  });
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
      <LookProvider look={lookOf(bundle.app.templateSlug)}>
        <GlanceContext.Provider value>
          <Animated.View key={bundle.app.slug} entering={FADE_IN} style={styles.stack}>
            {shown.map((comp) => (
              <View key={comp.id} testID={`home-glance-${comp.type}`}>
                {cardNode(comp, env)}
              </View>
            ))}
          </Animated.View>
        </GlanceContext.Provider>
      </LookProvider>
    </AppThemeProvider>
  );
}

function CardsLoading() {
  return (
    <View style={styles.stack} testID="home-glance-loading">
      <Skeleton height={98} radius={RADII.lg} />
      <Skeleton height={184} radius={RADII.lg} />
    </View>
  );
}

/** Home's title: iOS's Large Title, 34/41 (the board's `.hhead .site`). */
// TODO(token): agent S's title role; the app loads no bold Geist, so its semibold stands in.
const LARGE_TITLE = {
  fontFamily: FONTS.semibold,
  fontSize: 34,
  lineHeight: 41,
  letterSpacing: -0.6,
  color: COLORS.ink,
};

const styles = StyleSheet.create({
  sheet: { backgroundColor: COLORS.bg },
  overscroll: { position: "absolute", left: 0, right: 0, top: -1000, height: 1000 },
  // `.hhead`: 4 in at the top, 6 at the foot.
  head: {
    paddingTop: HOME_HEAD.padTop,
    paddingBottom: HOME_HEAD.padBottom,
    paddingHorizontal: SPACE.md,
  },
  // `.htop`: one 44 pt row; the title 2 under the buttons' top (`.htop > .hrow`).
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    minHeight: HOME_HEAD.arrow,
  },
  nameBox: { flexShrink: 1, alignSelf: "flex-start", marginTop: HOME_HEAD.titleTop },
  // `.site.wm`: the Large Title's 41 pt line, the wordmark 4.26 under its top.
  wordmark: { height: WORDMARK.line, paddingTop: WORDMARK.top },
  arrows: { flexDirection: "row", gap: SPACE.sm },
  // `.hsw button`: 44 round, the page's grey.
  arrow: {
    width: HOME_HEAD.arrow,
    height: HOME_HEAD.arrow,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  arrowOff: { opacity: 0.35 },
  // Each page its own height (`poc.html` .hpage).
  page: {
    paddingTop: HOME_HEAD.pageTop,
    paddingBottom: 2,
    paddingHorizontal: SPACE.md,
  },
  // The apps page: its panel starts at the page's top and runs to the screen's edges (`poc.html` .hslide[data-app="apps"]).
  appsPage: { paddingBottom: 2, paddingHorizontal: SPACE.md },
  inPlace: { paddingTop: HOME_HEAD.pageTop, paddingHorizontal: SPACE.md },
  stack: { gap: SPACE.sm },
  nothing: { paddingVertical: SPACE.lg, textAlign: "center" },
  // `.hdrow`: as tall with "Open" as without it (44 high), 8 under the page, so the dots sit the same on the apps page.
  foot: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 44 + SPACE.sm,
    paddingTop: SPACE.sm,
    paddingHorizontal: SPACE.md,
  },
  footSide: { flex: 1, alignItems: "flex-end" },
  dots: { flexDirection: "row" },
  dotHit: { width: 22, height: 28, alignItems: "center", justifyContent: "center" },
  dot: { width: 7, height: 7, borderRadius: RADII.pill, backgroundColor: COLORS.lineStrong },
  dotOn: { backgroundColor: COLORS.ink },
  // `.open`: a secondary pill, 44 tall, the page's grey with a hairline so its edge reads on white.
  open: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 44,
    paddingLeft: 18,
    paddingRight: 14,
    borderRadius: RADII.pill,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
    backgroundColor: COLORS.surface,
  },
  openWords: { fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 20, color: COLORS.ink },
});
