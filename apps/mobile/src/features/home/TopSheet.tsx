// Home's app half (`poc.html` homeInner, `.hsheet`): the logo sphere and the app's name with ‹ › beside it, the date, the
// apps' cards on the one sideways Pager with each page its own height, then the dots and "Open ›".
//
// With an app, the pager starts on one more page, Home's apps page (`poc.html` appsGrid, ./AppsPage.tsx): "storelah"
// where the name goes, what's due across the apps under "Notifications", each app as a card under "Apps"; a dot of its
// own first in the dots, and no "Open ›". Home opens on the first app, one page to its right.
//
// It ends on one more page, the "+" page (the owner's addition, in Home's own style): "New app" where
// the name goes, one card where an app's cards sit, a large "+" over "Templates", the whole card one button to the
// templates gallery, and a small "+" mark after the dots, lit on it. No "Open ›" there. It is how a new app starts.
//
// A page is one app's cards, drawn by the app page's own views from the same data. features/home/today.ts picks them,
// and renderer/glance.ts draws them flatter. Only the pages by the one on show are drawn. A swipe on the pager moves one
// app; ‹ ›, a dot or a capture landing elsewhere glides there, and only ‹ › and the dots slide the name in.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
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
import { LogoSphere } from "@/ui/BrandMarks";
import { Icon } from "@/ui/Icon";
import { EASE_PAGER, FADE_IN } from "@/ui/motion";
import { Pager } from "@/ui/Pager";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { AppThemeProvider, COLORS, HOME_TEXT, LookProvider, lookOf, RADII, SPACE } from "@/ui/tokens";

import { AppsPage } from "./AppsPage";
import { NameShine, useBinName } from "./BinFlight";
import { dotWindow, HOME_HEAD, MAX_DOTS, SPHERE } from "./layout";
import { glanceComponents, homeDate, homeSurface } from "./today";

const NO_FILTERS: readonly string[] = [];
/** The "+" page's name, where an app's goes, and its mark's in the dots. */
const NEW_APP = "New app";
/** The apps page's name, where an app's goes, and its dot's (`poc.html` HOME_NAME.apps). */
export const APPS_PAGE_NAME = "storelah";
/** The name's slide on ‹ › or a dot (`poc.html` homeGo). */
const SLIDE = { from: 28, duration: 200, easing: EASE_PAGER };

type SheetApp = { slug: string; name: string };

/**
 * Where a page is, in the pager's pages: the apps page (0), an app (1 … n, `app` its index in the apps) or the "+"
 * page (n + 1). With no apps there are no pages.
 */
export function pageOf(index: number, appCount: number): { kind: "apps" | "app" | "plus"; app: number } {
  if (index <= 0) return { kind: "apps", app: -1 };
  if (index > appCount) return { kind: "plus", app: -1 };
  return { kind: "app", app: index - 1 };
}

type Props = {
  /** The person's apps: the cards page through them. */
  apps: readonly SheetApp[];
  /** The page in view: 0 the apps page, then each app of `apps` from 1, then the "+" page (pageOf). */
  index: number;
  /** Selects a page, from the pager, ‹ › or a dot. */
  onSelect: (index: number) => void;
  /** Opens the app page. */
  onOpen: (() => void) | null;
  /** The "+" page's card: opens the templates gallery. */
  onNew: () => void;
  /** The day to show (the server's), YYYY-MM-DD. */
  today: string;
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

export function TopSheet({ apps, index, onSelect, onOpen, onNew, today, children, leave, position, moving }: Props) {
  const { top } = useSafeAreaInsets();
  // The apps page first, then the apps, then the "+" page; none with no apps.
  const pages = apps.length > 0 ? apps.length + 2 : 0;
  const at = pageOf(index, apps.length);
  const app = at.kind === "app" ? apps[at.app] : undefined;
  const plus = pages > 0 && at.kind === "plus";
  const appsPage = pages > 0 && at.kind === "apps";
  const contentStyle = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - leave.get() * 2) }));
  /** The last step by ‹ › or a dot, and which way: the name slides in from there. */
  const [slide, setSlide] = useState({ dir: 0, n: 0 });
  const step = (to: number) => {
    if (to === index || to < 0 || to >= pages) return;
    setSlide((s) => ({ dir: to > index ? 1 : -1, n: s.n + 1 }));
    onSelect(to);
  };
  return (
    <View style={[styles.sheet, { paddingTop: top + HOME_HEAD.belowStatusBar }]} testID="home-sheet">
      {/* The sheet's white continues above it when the page is pulled down. */}
      <View pointerEvents="none" style={styles.overscroll} />
      <Animated.View style={contentStyle}>
        <Header
          app={app}
          plus={plus}
          appsPage={appsPage}
          today={today}
          slide={slide}
          arrows={apps.length > 0}
          canBack={index > 0}
          canNext={index < pages - 1}
          onBack={() => step(index - 1)}
          onNext={() => step(index + 1)}
        />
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
              renderPage={(page, { near, height }) => {
                const which = pageOf(page, apps.length);
                return (
                  <View style={styles.page}>
                    {!near ? (
                      <View style={{ height }} />
                    ) : which.kind === "apps" ? (
                      <AppsPage appCount={apps.length} />
                    ) : which.kind === "plus" ? (
                      <NewAppCard onPress={onNew} />
                    ) : (
                      <AppCards app={apps[which.app]} />
                    )}
                  </View>
                );
              }}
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
  plus,
  appsPage,
  today,
  slide,
  arrows,
  canBack,
  canNext,
  onBack,
  onNext,
}: {
  app: SheetApp | undefined;
  /** On the "+" page: "New app" where the name goes. */
  plus: boolean;
  /** On the apps page: "storelah" where the name goes. */
  appsPage: boolean;
  today: string;
  slide: { dir: number; n: number };
  arrows: boolean;
  canBack: boolean;
  canNext: boolean;
  onBack: () => void;
  onNext: () => void;
}) {
  const date = homeDate(today);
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
  const name = plus ? NEW_APP : appsPage ? APPS_PAGE_NAME : (app?.name ?? "Storelah");
  return (
    <View style={styles.head}>
      <View style={styles.top}>
        <View style={styles.title}>
          <LogoSphere size={SPHERE} testID="home-sphere" />
          <Animated.View ref={self} collapsable={false} style={[styles.nameBox, nameStyle]}>
            <Text style={HOME_TEXT.name} accessibilityRole="header" numberOfLines={1} testID="home-title">
              {name}
            </Text>
            {app ? <NameShine slug={app.slug} name={app.name} /> : null}
          </Animated.View>
        </View>
        {arrows ? (
          <View style={styles.arrows} accessibilityRole="toolbar">
            <Arrow icon="back" label="Previous app" on={canBack} onPress={onBack} testID="home-prev" />
            <Arrow icon="chevronRight" label="Next app" on={canNext} onPress={onNext} testID="home-next" />
          </View>
        ) : null}
      </View>
      <Text style={styles.date} numberOfLines={1} testID="home-date">
        {`${date.weekday}, ${date.date}`}
      </Text>
    </View>
  );
}

function Arrow({
  icon,
  label,
  on,
  onPress,
  testID,
}: {
  icon: "back" | "chevronRight";
  label: string;
  on: boolean;
  onPress: () => void;
  testID: string;
}) {
  return (
    <PressableScale
      onPress={onPress}
      disabled={!on}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !on }}
      style={[styles.arrow, !on && styles.arrowOff]}
      testID={testID}
    >
      <Icon name={icon} size={20} tone="ink" />
    </PressableScale>
  );
}

/** The dots, a page's way of saying where it is (the apps page's first, then one per app, then the "+" mark), and "Open ›". */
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
  // The apps page's dot, one dot per app, then the "+" mark for the last page (it takes a dot's room).
  const at = pageOf(index, apps.length);
  const plus = at.kind === "plus";
  // The window of app dots stays by the page in view: the first app's on the apps page, the last's on the "+" page.
  const { from, to } = dotWindow(apps.length, plus ? apps.length - 1 : Math.max(0, at.app), MAX_DOTS - 2);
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
        <PressableScale
          onPress={() => onDot(apps.length + 1)}
          accessibilityRole="tab"
          accessibilityLabel={NEW_APP}
          accessibilityState={{ selected: plus }}
          style={styles.dotHit}
          testID="home-new-mark"
        >
          <Icon name="add" size={12} tone={plus ? "ink" : "ink3"} strokeWidth={2.4} />
        </PressableScale>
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
            <Text style={HOME_TEXT.open} tone="ink2" accessibilityRole="none" numberOfLines={1}>
              Open
            </Text>
            <Icon name="chevronRight" size={16} tone="ink2" />
          </PressableScale>
        ) : null}
      </View>
    </View>
  );
}

/** The "+" page's one card, where an app's cards sit: a large "+" and "Templates", the whole card one button. */
function NewAppCard({ onPress }: { onPress: () => void }) {
  return (
    <PressableScale
      onPress={onPress}
      haptic="light"
      accessibilityRole="button"
      accessibilityLabel="Templates"
      accessibilityHint="Opens the templates, to start a new app"
      style={styles.newCard}
      testID="home-new-card"
    >
      <Icon name="add" size={44} tone="ink" strokeWidth={1.6} />
      <Text style={HOME_TEXT.name} accessibilityRole="none" numberOfLines={1}>
        Templates
      </Text>
    </PressableScale>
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

const styles = StyleSheet.create({
  sheet: { backgroundColor: COLORS.bg },
  overscroll: { position: "absolute", left: 0, right: 0, top: -1000, height: 1000, backgroundColor: COLORS.bg },
  head: {
    paddingVertical: HOME_HEAD.padY,
    paddingHorizontal: SPACE.md,
    gap: HOME_HEAD.gap,
  },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  title: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10 },
  nameBox: { flexShrink: 1 },
  arrows: { flexDirection: "row", gap: SPACE.sm },
  arrow: {
    width: HOME_HEAD.arrow,
    height: HOME_HEAD.arrow,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  arrowOff: { opacity: 0.35 },
  date: { ...HOME_TEXT.date, color: COLORS.ink3 },
  // Each page its own height (`poc.html` .hpage).
  page: {
    paddingTop: HOME_HEAD.pageTop,
    paddingBottom: 2,
    paddingHorizontal: SPACE.md,
  },
  inPlace: { paddingTop: HOME_HEAD.pageTop, paddingHorizontal: SPACE.md },
  stack: { gap: SPACE.sm },
  nothing: { paddingVertical: SPACE.lg, textAlign: "center" },
  // As tall with "Open ›" as without it (it is 36 high, under the padding), so the dots sit the same on the "+" page.
  foot: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 36 + SPACE.xs,
    paddingTop: SPACE.xs,
    paddingHorizontal: SPACE.md,
  },
  footSide: { flex: 1, alignItems: "flex-end" },
  dots: { flexDirection: "row" },
  dotHit: { width: 22, height: 28, alignItems: "center", justifyContent: "center" },
  dot: { width: 7, height: 7, borderRadius: RADII.pill, backgroundColor: COLORS.lineStrong },
  dotOn: { backgroundColor: COLORS.ink },
  open: { flexDirection: "row", alignItems: "center", gap: 2, height: 36, paddingLeft: SPACE.sm, paddingRight: 2 },
  // An app's card's width and corner (the Overview cards on the page beside it), as tall as a short one.
  newCard: {
    minHeight: 184,
    alignItems: "center",
    justifyContent: "center",
    gap: SPACE.xs,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    backgroundColor: COLORS.surface,
  },
});
