// The Templates page (`poc.html` v70 SCREENS.templates), opened from Home's Add card and Settings' Templates row: a
// round back button, "Templates", one line on what they are, then one card per Storelah template in its app's palette
// (as on Home): its name, one line on what it does, and "Added" once the account has it; "More templates soon." under
// them. A card opens its template's page, whose back comes here, and back from here goes to Home.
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
import { Icon } from "@/ui/Icon";
import { PaletteRings } from "@/ui/PaletteRings";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, HOME, lookOf, RINGS, SECONDARY_TEXT, SPACE } from "@/ui/tokens";

export const TEMPLATES_TITLE = "Templates";
export const TEMPLATES_LINE = "Ready-made apps. Pick one and start adding.";
export const MORE_SOON = "More templates soon.";

/** A template's card (`poc.html` .tcard): 140 tall at least, radius 24, 18 in. */
const CARD = { minHeight: 140, radius: 24, padding: 18, gap: 12 };

export function TemplatesPage() {
  const router = useRouter();
  const { top, bottom } = useSafeAreaInsets();
  const query = useTemplates();
  const apps = useApps().data?.apps;
  const shown = useMemo(() => featured(query.data?.templates ?? []), [query.data]);
  const added = useMemo(() => new Set((apps ?? []).map((a) => a.templateSlug).filter(Boolean)), [apps]);
  const back = () => (router.canGoBack() ? router.back() : router.navigate(LINKS.home));
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingTop: top + SPACE.sm, paddingBottom: bottom + SPACE.xl }]}
      testID="templates-page"
    >
      <PressableScale
        onPress={back}
        accessibilityRole="button"
        accessibilityLabel="Back"
        style={styles.back}
        testID="templates-back"
      >
        <Icon name="back" size={20} tone="ink" strokeWidth={2} />
      </PressableScale>
      <Text style={styles.title} accessibilityRole="header">
        {TEMPLATES_TITLE}
      </Text>
      <Text style={styles.line}>{TEMPLATES_LINE}</Text>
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
              const palette = lookOf(t.slug).palette;
              const has = added.has(t.slug);
              return (
                <PressableScale
                  key={t.slug}
                  onPress={() => router.push(LINKS.template(t.slug))}
                  accessibilityRole="button"
                  accessibilityLabel={[t.name, t.description, has ? "Added" : null].filter(Boolean).join(", ")}
                  accessibilityHint="Opens the template"
                  style={[
                    styles.card,
                    { backgroundColor: palette.steps[0] },
                    palette.shade ? { experimental_backgroundImage: palette.shade } : null,
                  ]}
                  testID={`templates-card-${t.slug}`}
                >
                  <PaletteRings colors={palette.steps.slice(1)} radii={RINGS.templateCard} />
                  <Text style={styles.name} numberOfLines={1}>
                    {t.name}
                  </Text>
                  {t.description ? (
                    <Text style={styles.say} numberOfLines={2}>
                      {t.description}
                    </Text>
                  ) : null}
                  {has ? (
                    <View style={[styles.on, { backgroundColor: palette.strip }]} testID={`templates-added-${t.slug}`}>
                      <Text style={styles.onWords}>Added</Text>
                    </View>
                  ) : null}
                </PressableScale>
              );
            })
          : query.isPending
            ? [0, 1].map((i) => <Skeleton key={i} height={CARD.minHeight} radius={CARD.radius} />)
            : null}
      </View>
      <Text style={styles.more}>{MORE_SOON}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  content: { paddingHorizontal: SPACE.md, gap: SPACE.md },
  back: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.surface,
  },
  // `.t-display`: 32/38 semibold.
  title: {
    marginTop: SPACE.sm,
    fontFamily: FONTS.semibold,
    fontSize: 32,
    lineHeight: 38,
    letterSpacing: -0.6,
    color: COLORS.ink,
  },
  // `.tpls-sub`: 16/22 ink-3, close under the title.
  line: { marginTop: -12, fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22, color: SECONDARY_TEXT },
  cards: { gap: CARD.gap, marginTop: 4 },
  card: {
    minHeight: CARD.minHeight,
    padding: CARD.padding,
    gap: 4,
    alignItems: "flex-start",
    borderRadius: CARD.radius,
    borderCurve: "continuous",
    overflow: "hidden",
    boxShadow: HOME.appCardShine,
  },
  name: { fontFamily: FONTS.semibold, fontSize: 22, lineHeight: 28, letterSpacing: -0.3, color: COLORS.paperInk },
  say: { maxWidth: "68%", fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20, color: COLORS.paperInk },
  on: { marginTop: 10, height: 24, paddingHorizontal: 10, borderRadius: 12, justifyContent: "center" },
  onWords: { fontFamily: FONTS.medium, fontSize: 13, lineHeight: 18, color: COLORS.paperInk },
  more: {
    marginTop: SPACE.sm,
    textAlign: "center",
    fontFamily: FONTS.regular,
    fontSize: 13,
    lineHeight: 18,
    color: SECONDARY_TEXT,
  },
});
