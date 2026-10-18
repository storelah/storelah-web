// Home's top sheet: the light half of the screen. The wordmark and "Open ↗" (the selected app full screen), the app's
// glance (its first figure card and the card that pictures it, drawn by the app page's own views from the same data;
// features/home/today.ts picks them, renderer/glance.ts flattens them), and the day in large type. Its bottom corners
// round off into the dark band below.
import { Image } from "expo-image";
import { useMemo, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { parsePageFilters } from "@storelah/shared/records/filters";
import { activeTheme } from "@storelah/shared/theme/palettes";

import { useOverviewData } from "@/lib/api/queries/data";
import type { AppBundle } from "@/lib/api/queries/apps";
import { cardNode } from "@/renderer/Renderer";
import { GlanceContext } from "@/renderer/glance";
import { Banner } from "@/ui/Banner";
import { Icon } from "@/ui/Icon";
import { FADE_IN } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { AppThemeProvider, COLORS, FONTS, RADII, SPACE, TYPE } from "@/ui/tokens";

import { glanceComponents, homeDate } from "./today";

const WORDMARK = require("../../../assets/brand/wordmark.png");
/** The wordmark's drawn size (its art is 790.8 × 156.1). */
const WORDMARK_H = 18;
const WORDMARK_W = (WORDMARK_H * 790.8) / 156.1;

const NO_FILTERS: readonly string[] = [];

type Props = {
  /** The selected app's bundle; undefined while it loads. */
  bundle: AppBundle | undefined;
  /** The selected app's name, for "Open" (known from the apps list before its bundle loads). */
  appName: string | null;
  onOpen: (() => void) | null;
  /** The day to show (the server's), YYYY-MM-DD. */
  today: string;
  /** In place of the glance: no apps yet (the starters), or a failure. */
  children?: ReactNode;
};

export function TopSheet({ bundle, appName, onOpen, today, children }: Props) {
  const { top } = useSafeAreaInsets();
  const date = homeDate(today);
  return (
    <View style={[styles.sheet, { paddingTop: top }]} testID="home-sheet">
      <View style={styles.header}>
        <Image
          source={WORDMARK}
          style={styles.wordmark}
          contentFit="contain"
          accessible
          accessibilityRole="header"
          accessibilityLabel="Storelah"
        />
        {onOpen ? (
          <PressableScale
            onPress={onOpen}
            accessibilityRole="button"
            accessibilityLabel={appName ? `Open ${appName}` : "Open"}
            accessibilityHint="Shows the app full screen"
            testID="home-open"
            style={styles.open}
          >
            <Text style={styles.openText}>Open</Text>
            <Icon name="arrowUpRight" size={14} tone="ink" strokeWidth={1.7} />
          </PressableScale>
        ) : null}
      </View>
      <View style={styles.tiles}>{children ?? (bundle ? <Glance bundle={bundle} /> : <GlanceLoading />)}</View>
      <View
        style={styles.date}
        accessible
        accessibilityLabel={`${date.weekday}, ${date.day} ${date.month}`}
        testID="home-date"
      >
        <Text style={styles.weekday} numberOfLines={1}>
          {date.weekday}
        </Text>
        <Text tone="ink3" style={styles.month} numberOfLines={1}>
          {date.month}
        </Text>
        <Text tabular style={styles.day} numberOfLines={1}>
          {date.day}
        </Text>
      </View>
    </View>
  );
}

/** The app's glance cards, from the Overview's batch query (one request answers every card). */
function Glance({ bundle }: { bundle: AppBundle }) {
  const shown = useMemo(() => glanceComponents(bundle.components), [bundle.components]);
  const query = useOverviewData(bundle.app.slug, NO_FILTERS, { enabled: shown.length > 0 });
  const byKey = useMemo(() => new Map(bundle.collections.map((c) => [c.key, c])), [bundle.collections]);
  const current = useMemo(() => parsePageFilters([], bundle.collections), [bundle.collections]);
  const theme = useMemo(() => activeTheme(bundle.app), [bundle.app]);
  if (shown.length === 0) {
    return (
      <Text tone="ink3" style={styles.nothing}>
        Nothing to show at a glance. Open the app to see it all.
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
            <View key={comp.id} testID={`home-glance-${comp.type}`}>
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
    paddingHorizontal: SPACE.md,
    paddingBottom: SPACE.xs - 1,
    backgroundColor: COLORS.bg,
    borderBottomLeftRadius: 36,
    borderBottomRightRadius: 36,
    borderCurve: "continuous",
  },
  header: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  wordmark: { width: WORDMARK_W, height: WORDMARK_H },
  open: {
    minHeight: 32,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.xs,
    paddingHorizontal: SPACE.sm + SPACE.xs,
    borderRadius: RADII.pill,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.line,
    backgroundColor: COLORS.bg,
  },
  openText: { fontFamily: FONTS.medium, fontSize: TYPE.md, lineHeight: 20 },
  tiles: { marginTop: SPACE.sm },
  stack: { gap: SPACE.sm },
  nothing: { paddingVertical: SPACE.lg, textAlign: "center" },
  date: { marginTop: SPACE.sm + 1, minHeight: 48, flexDirection: "row", alignItems: "baseline" },
  weekday: { flex: 1, fontFamily: FONTS.semibold, fontSize: 30, lineHeight: 36, letterSpacing: -0.6 },
  month: { flexShrink: 1, fontSize: TYPE.lg, lineHeight: 22, textAlign: "center" },
  day: {
    flex: 1,
    fontFamily: FONTS.semibold,
    fontSize: 44,
    lineHeight: 48,
    letterSpacing: -1.2,
    textAlign: "right",
  },
});
