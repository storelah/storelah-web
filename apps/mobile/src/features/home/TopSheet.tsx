// An app's Home page's app half (the Templates board's homeInner, `.hsheet`, round 46): a round back button to the Shelf
// and the app's name as a Large Title, the app's cards, then the "Open" pill. No date line, no dots and no ‹ ›: the page
// shows in Home's place when the Home store selects an app (nothing does now: a poster pushes the app's page, and a
// capture lands on the Shelf), one app at a time, and the back button, the dock's Home and Android's back all return to
// the Shelf.
//
// The cards are drawn by the app page's own views from the same data. features/home/today.ts picks them, and
// renderer/glance.ts draws them flatter.
import { useMemo, useRef } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { parsePageFilters } from "@storelah/shared/records/filters";
import { activeTheme } from "@storelah/shared/theme/palettes";

import { useAppBundle, type AppBundle } from "@/lib/api/queries/apps";
import { useOverviewData } from "@/lib/api/queries/data";
import { cardNode } from "@/renderer/Renderer";
import { GlanceContext, GlanceOpenContext } from "@/renderer/glance";
import { Banner } from "@/ui/Banner";
import { Icon } from "@/ui/Icon";
import { FADE_IN } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import {
  AppThemeProvider,
  FONTS,
  LookProvider,
  lookOf,
  RADII,
  SPACE,
  useThemedStyles,
  type ThemeLook,
} from "@/ui/tokens";

import { NameShine, useBinName } from "./BinFlight";
import { HOME_HEAD } from "./layout";
import { homeCards, homeSurface } from "./today";

const NO_FILTERS: readonly string[] = [];
export const BACK_TO_HOME = "Back to Home";

type SheetApp = { slug: string; name: string };

type Props = {
  /** The app whose page this is; none while the apps are read. */
  app: SheetApp | undefined;
  /** Back to the Shelf. */
  onBack: () => void;
  /** Opens the app page. */
  onOpen: (() => void) | null;
  /**
   * How far Home is through leaving for the app page, 0..1 (0 when it is not): the sheet's own content fades out in the
   * first half, so it never sits on the page fading in over it.
   */
  leave: SharedValue<number>;
};

export function TopSheet({ app, onBack, onOpen, leave }: Props) {
  const { top } = useSafeAreaInsets();
  const contentStyle = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - leave.get() * 2) }));
  const themed = useThemedStyles(makeThemed);
  return (
    <View style={themed.page} testID="home-sheet">
      <View style={{ paddingTop: top + HOME_HEAD.belowStatusBar }} testID="home-head-ground">
        {/* The header's ground continues above it when the page is pulled down. */}
        <View pointerEvents="none" style={[styles.overscroll, themed.page]} />
        <Animated.View style={contentStyle}>
          <Header app={app} onBack={onBack} />
        </Animated.View>
      </View>
      <Animated.View style={contentStyle}>
        <GlanceOpenContext.Provider value={onOpen}>
          <View style={styles.page}>{app ? <AppCards app={app} /> : <CardsLoading />}</View>
        </GlanceOpenContext.Provider>
        {app ? <Foot onOpen={onOpen} name={app.name} /> : null}
      </Animated.View>
    </View>
  );
}

/** `.hrow:has(.hbk)`: the round back button, then the app's name. */
function Header({ app, onBack }: { app: SheetApp | undefined; onBack: () => void }) {
  // A saved entry's paper ball lands in this name, which lights up as it does (BinFlight.tsx).
  const self = useRef<View>(null);
  useBinName(app?.slug ?? "", self);
  const themed = useThemedStyles(makeThemed);
  return (
    <View style={styles.head}>
      <View style={styles.top}>
        <PressableScale
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel={BACK_TO_HOME}
          style={[styles.back, themed.grey]}
          testID="home-back"
        >
          <Icon name="back" size={20} tone="ink" />
        </PressableScale>
        <View ref={self} collapsable={false} style={styles.nameBox}>
          <Text style={[LARGE_TITLE, themed.ink]} accessibilityRole="header" numberOfLines={1} testID="home-title">
            {app?.name ?? ""}
          </Text>
          {app ? <NameShine slug={app.slug} name={app.name} /> : null}
        </View>
      </View>
    </View>
  );
}

/** "Open ›", at the page's right under its cards. */
function Foot({ onOpen, name }: { onOpen: (() => void) | null; name: string }) {
  const themed = useThemedStyles(makeThemed);
  return (
    <View style={styles.foot}>
      {onOpen ? (
        <PressableScale
          onPress={onOpen}
          accessibilityRole="button"
          accessibilityLabel={`Open ${name}`}
          accessibilityHint="Shows the app full screen"
          style={[styles.open, themed.open]}
          testID="home-open"
        >
          <Text style={[styles.openWords, themed.ink]} accessibilityRole="none" numberOfLines={1}>
            Open
          </Text>
          <Icon name="chevronRight" size={16} tone="ink2" />
        </PressableScale>
      ) : null}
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
  const shown = useMemo(() => homeCards(bundle), [bundle]);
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

/** Home's title: iOS's Large Title, Bold 34/41 (the board's `.hhead .site`, 700). */
const LARGE_TITLE = {
  fontFamily: FONTS.bold,
  fontSize: 34,
  lineHeight: 41,
  letterSpacing: -0.6,
};

const styles = StyleSheet.create({
  overscroll: { position: "absolute", left: 0, right: 0, top: -1000, height: 1000 },
  // `.hhead`: 4 in at the top, 6 at the foot.
  head: {
    paddingTop: HOME_HEAD.padTop,
    paddingBottom: HOME_HEAD.padBottom,
    paddingHorizontal: SPACE.md,
  },
  // `.htop`, `.hrow:has(.hbk)`: one 44 pt row, the back button and the name centred on it, 10 apart.
  top: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: HOME_HEAD.arrow },
  nameBox: { flexShrink: 1 },
  // `.hbk`: 44 round, the page's grey.
  back: {
    width: HOME_HEAD.arrow,
    height: HOME_HEAD.arrow,
    borderRadius: RADII.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  // `.hpage`.
  page: {
    paddingTop: HOME_HEAD.pageTop,
    paddingBottom: 2,
    paddingHorizontal: SPACE.md,
  },
  stack: { gap: SPACE.sm },
  nothing: { paddingVertical: SPACE.lg, textAlign: "center" },
  // `.hdrow`: 44 high, 8 under the page, "Open" at its right.
  foot: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    minHeight: 44 + SPACE.sm,
    paddingTop: SPACE.sm,
    paddingHorizontal: SPACE.md,
  },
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
  },
  openWords: { fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 20 },
});

// Colour only, one set per scheme (useThemedStyles): the page, its grey, its strong hairline and its ink.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    page: { backgroundColor: t.ink.bg },
    grey: { backgroundColor: t.ink.surface },
    open: { borderColor: t.ink.lineStrong, backgroundColor: t.ink.surface },
    ink: { color: t.ink.ink },
  });
