// The Templates page (board v92 SCREENS.templates, round 68), opened from Home's Templates tile and Settings' Templates
// row: the round back button and "Templates" on one 44 pt row, as an app page's header, the line on what they are under
// it from the title's left edge, then one poster per Storelah template in its app's palette, in Home's poster type: its
// name on a white chip, an example figure over its label, then one line on what it does and "Added" once the account has
// it; "More templates soon." under them. A poster opens its template's page, whose back comes here, and back from here
// goes to Home.
import { useRouter } from "expo-router";
import { useMemo } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { featured } from "@storelah/shared/templates/gallery";

import { ReadOnlyNotice } from "@/features/shell/ReadOnlyNotice";
import { useApps } from "@/lib/api/queries/apps";
import { useTemplates } from "@/lib/api/queries/templates";
import { LINKS } from "@/lib/links";
import { Banner } from "@/ui/Banner";
import { Icon, iconStroke } from "@/ui/Icon";
import { PaletteRings } from "@/ui/PaletteRings";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import Svg, { Path } from "react-native-svg";

import { COLORS, FONTS, lookOf, RINGS, SPACE, TEXT, useThemedStyles, type ThemeLook } from "@/ui/tokens";

export const TEMPLATES_TITLE = "Templates";
export const TEMPLATES_LINE = "Ready-made apps. Pick one and start adding.";
export const MORE_SOON = "More templates soon.";

/** A template's poster (`.tcard.tposter`, round 68): Home's poster's 20 corners and 16 padding, 16 apart. */
const CARD = { radius: 20, padding: 16, gap: 16, waiting: 208 };
/**
 * The figure's line: iOS clips a glyph to its line and Geist stands 1.3 of its size, so the 51 pt figure takes its whole
 * 66 line and gives 10 back above and below, taking the board's 0.9 line (46) with its baseline where the board's sits
 * (as PR #150 does for `TEXT.hero`; set here too so the page holds before and after that lands).
 */
const FIGURE = { line: 66, giveBack: 10 };
/** The header row (`.topbar.tpl-hd`): the 44 pt back button, 12, the title. */
const HEAD = { row: 44, gap: 12 };

/** "Added"'s tick (`.tc-on svg`: 13). */
function Tick() {
  return (
    <Svg width={13} height={13} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4.5 12.75 9.75 18 19.5 6"
        stroke={COLORS.paperInk}
        strokeWidth={(iconStroke(13) * 24) / 13}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function TemplatesPage() {
  const router = useRouter();
  const { top, bottom } = useSafeAreaInsets();
  const query = useTemplates();
  const apps = useApps().data?.apps;
  const shown = useMemo(() => featured(query.data?.templates ?? []), [query.data]);
  const added = useMemo(() => new Set((apps ?? []).map((a) => a.templateSlug).filter(Boolean)), [apps]);
  const back = () => (router.canGoBack() ? router.back() : router.navigate(LINKS.home));
  const themed = useThemedStyles(makeThemed);
  return (
    <ScrollView
      style={[styles.screen, themed.screen]}
      contentContainerStyle={[styles.content, { paddingTop: top + SPACE.sm, paddingBottom: bottom + SPACE.xl }]}
      testID="templates-page"
    >
      <View style={styles.head} testID="templates-head">
        <PressableScale
          onPress={back}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={[styles.back, themed.back]}
          testID="templates-back"
        >
          <Icon name="back" size={20} tone="ink" strokeWidth={2} />
        </PressableScale>
        <Text style={[styles.title, themed.ink]} accessibilityRole="header" numberOfLines={1}>
          {TEMPLATES_TITLE}
        </Text>
      </View>
      <Text style={[styles.line, themed.secondary]}>{TEMPLATES_LINE}</Text>
      <ReadOnlyNotice />
      {query.isError && !query.data ? (
        <Banner
          tone="bad"
          title="Templates did not load"
          message="Check your connection, then try again."
          action={{ label: "Try Again", onPress: () => void query.refetch() }}
        />
      ) : null}
      <View style={styles.cards}>
        {query.data
          ? shown.map((t) => {
              const look = lookOf(t.slug);
              const palette = look.palette;
              const example = look.poster.example;
              const has = added.has(t.slug);
              return (
                <PressableScale
                  key={t.slug}
                  onPress={() => router.push(LINKS.template(t.slug))}
                  scale={0.98}
                  accessibilityRole="button"
                  accessibilityLabel={[t.name, t.description, has ? "Added" : null].filter(Boolean).join(", ")}
                  accessibilityHint="Opens the template"
                  style={[styles.card, { backgroundColor: palette.steps[0] }]}
                  testID={`templates-card-${t.slug}`}
                >
                  {/* Outermost first: the palette's lighter four from the corner. */}
                  <PaletteRings colors={palette.steps.slice(1)} radii={RINGS.templatePoster} />
                  <View style={styles.chip}>
                    <Text style={[styles.chipWords, { color: palette.steps[0] }]} numberOfLines={1}>
                      {t.name}
                    </Text>
                  </View>
                  {example ? (
                    <View
                      accessibilityElementsHidden
                      importantForAccessibility="no-hide-descendants"
                      testID={`templates-example-${t.slug}`}
                    >
                      <Text variant="hero" style={styles.onPaper} numberOfLines={1} tabular>
                        {example.figure}
                      </Text>
                      <Text style={styles.label} numberOfLines={1}>
                        {example.label}
                      </Text>
                    </View>
                  ) : null}
                  <View style={styles.foot}>
                    {t.description ? (
                      <Text style={styles.say} numberOfLines={3}>
                        {t.description}
                      </Text>
                    ) : (
                      <View style={styles.flex} />
                    )}
                    {has ? (
                      <View
                        style={[styles.on, { backgroundColor: palette.strip }]}
                        testID={`templates-added-${t.slug}`}
                      >
                        <Tick />
                        <Text style={styles.onWords}>Added</Text>
                      </View>
                    ) : null}
                  </View>
                </PressableScale>
              );
            })
          : query.isPending
            ? [0, 1].map((i) => <Skeleton key={i} height={CARD.waiting} radius={CARD.radius} />)
            : null}
      </View>
      <Text style={[styles.more, themed.secondary]}>{MORE_SOON}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: SPACE.md, gap: SPACE.md },
  // `.topbar.tpl-hd` (round 68): the back button and the title on one 44 pt row, 12 apart, 4 down.
  head: { flexDirection: "row", alignItems: "center", gap: HEAD.gap, height: HEAD.row, marginTop: 4 },
  back: {
    width: HEAD.row,
    height: HEAD.row,
    borderRadius: HEAD.row / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  // `.tpl-t`: an app page's header, 700 28/34 at -0.56 (board v103 measures it Bold; FONTS.bold since B4's Geist-Bold).
  title: {
    flexShrink: 1,
    fontFamily: FONTS.bold,
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.56,
  },
  // `.tpls-sub`: Meta 14/20 in ink-3, under the row from the title's left edge (44 + 12), 20 over the first poster.
  line: {
    marginTop: -SPACE.md,
    marginBottom: 4,
    marginLeft: HEAD.row + HEAD.gap,
    fontFamily: FONTS.regular,
    fontSize: 14,
    lineHeight: 20,
  },
  cards: { gap: CARD.gap },
  // `.tcard.tposter`: the palette's darkest step, 16 in, 20 round, the height from what it holds.
  card: {
    padding: CARD.padding,
    borderRadius: CARD.radius,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  // `.tc-name`: a white pill, 2 by 8 in, 500 12/16 in the poster's darkest step.
  chip: {
    alignSelf: "flex-start",
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: 999,
    backgroundColor: COLORS.paperInk,
  },
  chipWords: { ...TEXT.badge },
  // `.tc-big`: 32 under the chip, on its whole line (FIGURE).
  onPaper: {
    color: COLORS.paperInk,
    lineHeight: FIGURE.line,
    marginTop: 32 - FIGURE.giveBack,
    marginBottom: -FIGURE.giveBack,
  },
  // `.tc-lbl`: 600 16/22, 4 under the figure.
  label: { marginTop: 4, fontFamily: FONTS.semibold, fontSize: 16, lineHeight: 22, color: COLORS.paperInk },
  // `.tc-foot`: 12 under, the line and "Added" on its foot.
  foot: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 12, marginTop: 12 },
  flex: { flex: 1 },
  // `.tc-say`: 500 14/20, white at .86.
  say: {
    flex: 1,
    minWidth: 0,
    fontFamily: FONTS.medium,
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.paperInk,
    opacity: 0.86,
  },
  // `.tc-on`: 28 high, 9 and 12 in, round 14, the palette's strip; its tick and 600 13/28.
  on: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 28,
    paddingLeft: 9,
    paddingRight: 12,
    borderRadius: 14,
  },
  onWords: { fontFamily: FONTS.semibold, fontSize: 13, lineHeight: 28, color: COLORS.paperInk },
  more: {
    marginTop: SPACE.sm,
    textAlign: "center",
    fontFamily: FONTS.regular,
    fontSize: 13,
    lineHeight: 18,
  },
});

// Colour only, one set per scheme (useThemedStyles): the page, the back button, the title and the quiet lines. The
// posters keep their palettes in both. The back button is the page's grey in light and the board's glass (`.glassbtn`,
// `--glass-fill`) in dark, where the dark grey would sink into the page.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    screen: { backgroundColor: t.ink.bg },
    back: { backgroundColor: t.dark ? t.glassFill : t.ink.surface },
    ink: { color: t.ink.ink },
    secondary: { color: t.secondaryText },
  });
