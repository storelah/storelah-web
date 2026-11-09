// Home's apps page, the first page of its pager, left of the first app (`poc.html` appsGrid, appsNotes): what's due now
// across the apps, as iOS draws notifications, under "Notifications"; then each app as a card in its colour, two a row,
// under "Apps". Both come from GET /api/home/now (docs/architecture/notifications.md): the list is what the apps'
// notification rules hold now, overdue first, and each card's figure and pill are its template's words. A row or a card
// opens its app. The list shows three rows at a time and scrolls by whole rows for the rest, fading at its foot.
import { useRouter } from "expo-router";
import { memo } from "react";
import { ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";

import { NOTHING_DUE } from "@storelah/shared/logs/notification";

import { useHomeNow, type DueLine, type HomeNowResponse } from "@/lib/api/queries/home";
import { LINKS } from "@/lib/links";
import { Banner } from "@/ui/Banner";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, HOME, lookOf, SECONDARY_TEXT, SPACE } from "@/ui/tokens";

/** A row of the list (`poc.html` .note): 72 tall, 8 apart; three show, with the list's 4 on top. */
export const NOTE = { height: 72, gap: 8, shown: 3, top: 4 };
/** The list's height when it scrolls: three whole rows. */
export const NOTES_HEIGHT = NOTE.shown * NOTE.height + (NOTE.shown - 1) * NOTE.gap + NOTE.top;
/** An app's card (`poc.html` .appcard): 172 tall, radius 24, 12 apart, two a row. */
const CARD = { height: 172, radius: 24, gap: 12, padding: 14 };
export const NOTIFICATIONS_TITLE = "Notifications";
export const APPS_TITLE = "Apps";

/** The app's line icon (`poc.html` APP_ICON): Expenses' wallet, To-do's ticked box, else four squares. */
function AppLineIcon({ templateSlug }: { templateSlug: string | null }) {
  const stroke = {
    stroke: COLORS.bg,
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    fill: "none",
  } as const;
  if (templateSlug === "personal-finance") {
    return (
      <Svg width={20} height={20} viewBox="0 0 24 24">
        <Path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H17a1 1 0 0 1 1 1v2" {...stroke} />
        <Path d="M4 7.5V17a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1v-3" {...stroke} />
        <Path d="M20.5 10H17a2 2 0 0 0 0 4h3.5a.5.5 0 0 0 .5-.5v-3a.5.5 0 0 0-.5-.5Z" {...stroke} />
      </Svg>
    );
  }
  if (templateSlug === "todo") {
    return (
      <Svg width={20} height={20} viewBox="0 0 24 24">
        <Rect x={4} y={4} width={16} height={16} rx={4} {...stroke} />
        <Path d="m8.5 12.3 2.4 2.4 4.6-5" {...stroke} />
      </Svg>
    );
  }
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Rect x={4} y={4} width={7} height={7} rx={2} {...stroke} />
      <Rect x={13} y={4} width={7} height={7} rx={2} {...stroke} />
      <Rect x={4} y={13} width={7} height={7} rx={2} {...stroke} />
      <Rect x={13} y={13} width={7} height={7} rx={2} {...stroke} />
    </Svg>
  );
}

/** One line: the app's emoji on a white tile, its name and when, the subject in bold, one line of detail. */
const DueRow = memo(function DueRow({ line, onOpen }: { line: DueLine; onOpen: (slug: string) => void }) {
  return (
    <PressableScale
      onPress={() => onOpen(line.appSlug)}
      accessibilityRole="button"
      accessibilityLabel={[line.appName, line.when, line.subject, line.detail].filter(Boolean).join(", ")}
      accessibilityHint={`Opens ${line.appName}`}
      style={styles.note}
      testID={`home-due-${line.id}`}
    >
      <View style={styles.tile} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Text system style={styles.emoji}>
          {line.emoji}
        </Text>
      </View>
      <View style={styles.noteBody}>
        <View style={styles.noteHead}>
          <Text style={styles.noteApp} numberOfLines={1}>
            {line.appName}
          </Text>
          <Text
            style={[styles.noteWhen, line.late && styles.noteLate]}
            numberOfLines={1}
            testID={`home-due-when-${line.id}`}
          >
            {line.when}
          </Text>
        </View>
        <Text style={styles.noteSubject} numberOfLines={1}>
          {line.subject}
        </Text>
        {line.detail ? (
          <Text style={styles.noteDetail} numberOfLines={1}>
            {line.detail}
          </Text>
        ) : null}
      </View>
    </PressableScale>
  );
});

/** The list: every line, three in sight and the rest a scroll away, snapping to whole rows; or "Nothing due today." */
function DueList({ entries, onOpen }: { entries: readonly DueLine[]; onOpen: (slug: string) => void }) {
  if (entries.length === 0) {
    return (
      <Text style={styles.none} testID="home-due-none">
        {NOTHING_DUE}
      </Text>
    );
  }
  const rows = entries.map((line, i) => (
    <View key={line.id} style={i > 0 ? styles.noteGap : null}>
      <DueRow line={line} onOpen={onOpen} />
    </View>
  ));
  if (entries.length <= NOTE.shown)
    return (
      <View style={styles.notes} testID="home-due-list">
        {rows}
      </View>
    );
  return (
    <View style={{ height: NOTES_HEIGHT }} testID="home-due-list">
      <ScrollView
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        snapToInterval={NOTE.height + NOTE.gap}
        decelerationRate="fast"
        contentContainerStyle={styles.notesScroll}
        accessibilityLabel="Due now"
        testID="home-due-scroll"
      >
        {rows}
      </ScrollView>
      <View pointerEvents="none" style={styles.notesFade} testID="home-due-fade" />
    </View>
  );
}

type Card = HomeNowResponse["cards"][number];

/** One app as a card in its colour: its icon and name, its figure over its caption, and its white pill. */
const AppCard = memo(function AppCard({
  card,
  width,
  onOpen,
}: {
  card: Card;
  width: number;
  onOpen: (slug: string) => void;
}) {
  const look = lookOf(card.templateSlug);
  return (
    <PressableScale
      onPress={() => onOpen(card.appSlug)}
      accessibilityRole="button"
      accessibilityLabel={[card.appName, card.figure && `${card.figure} ${card.caption ?? ""}`.trim(), card.pill]
        .filter(Boolean)
        .join(", ")}
      accessibilityHint={`Opens ${card.appName}`}
      style={[styles.card, { width, backgroundColor: look.paper }]}
      testID={`home-app-card-${card.appSlug}`}
    >
      <View style={styles.cardTop}>
        <AppLineIcon templateSlug={card.templateSlug} />
        <Text style={styles.cardName} numberOfLines={1}>
          {card.appName}
        </Text>
      </View>
      {card.figure ? (
        <View>
          <Text style={styles.cardFigure} numberOfLines={1} tabular>
            {card.figure}
          </Text>
          {card.caption ? (
            <Text style={styles.cardCaption} numberOfLines={1}>
              {card.caption}
            </Text>
          ) : null}
        </View>
      ) : null}
      {card.pill ? (
        <View style={styles.pill}>
          <Text style={styles.pillText} numberOfLines={1}>
            {card.pill}
          </Text>
        </View>
      ) : null}
    </PressableScale>
  );
});

/** Home's first page. `appCount`: how many cards to hold room for while the page's read is on its way. */
export function AppsPage({ appCount }: { appCount: number }) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { data, isError, refetch } = useHomeNow();
  const open = (slug: string) => router.push(LINKS.app(slug));
  const cardWidth = (width - 2 * SPACE.md - CARD.gap) / 2;
  return (
    <View style={styles.page} testID="home-apps-page">
      <Text style={styles.title} accessibilityRole="header" testID="home-apps-notifications">
        {NOTIFICATIONS_TITLE}
      </Text>
      {data ? (
        <DueList entries={data.entries ?? []} onOpen={open} />
      ) : isError ? (
        <Banner
          tone="bad"
          title="What's due did not load"
          message="Check your connection, then try again."
          action={{ label: "Try Again", onPress: () => void refetch() }}
          testID="home-apps-error"
        />
      ) : (
        <View style={styles.notes}>
          <Skeleton height={NOTE.height} radius={20} />
        </View>
      )}
      <Text style={styles.title} accessibilityRole="header" testID="home-apps-title">
        {APPS_TITLE}
      </Text>
      <View style={styles.cards} testID="home-app-cards">
        {data
          ? (data.cards ?? []).map((card) => <AppCard key={card.appSlug} card={card} width={cardWidth} onOpen={open} />)
          : Array.from({ length: Math.max(1, appCount) }, (_, i) => (
              <Skeleton key={i} width={cardWidth} height={CARD.height} radius={CARD.radius} />
            ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // `poc.html` .hpage's 8 between its parts.
  page: { gap: 8 },
  // `.apps-h`: a plain section title, 8 under what's above it.
  title: { marginTop: 8, fontFamily: FONTS.semibold, fontSize: 17, lineHeight: 22, color: COLORS.ink },
  notes: { paddingTop: NOTE.top },
  notesScroll: { paddingTop: NOTE.top },
  noteGap: { marginTop: NOTE.gap },
  notesFade: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 28,
    experimental_backgroundImage: HOME.notesFade,
  },
  none: { marginTop: 4, fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20, color: SECONDARY_TEXT },
  note: {
    height: NOTE.height,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderCurve: "continuous",
    backgroundColor: COLORS.surface,
  },
  tile: {
    width: 38,
    height: 38,
    borderRadius: 10,
    borderCurve: "continuous",
    backgroundColor: COLORS.bg,
    boxShadow: HOME.noteTileShadow,
    alignItems: "center",
    justifyContent: "center",
  },
  emoji: { fontSize: 21, lineHeight: 26 },
  noteBody: { flex: 1, minWidth: 0 },
  noteHead: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 8 },
  noteApp: { flexShrink: 1, fontFamily: FONTS.semibold, fontSize: 13, lineHeight: 16, color: SECONDARY_TEXT },
  noteWhen: { flexShrink: 0, fontFamily: FONTS.regular, fontSize: 13, lineHeight: 18, color: SECONDARY_TEXT },
  noteLate: { color: COLORS.bad },
  noteSubject: { fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 20, color: COLORS.ink },
  noteDetail: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20, color: COLORS.ink2 },
  cards: { flexDirection: "row", flexWrap: "wrap", gap: CARD.gap, paddingTop: 4, paddingBottom: 12 },
  card: {
    height: CARD.height,
    padding: CARD.padding,
    gap: 6,
    borderRadius: CARD.radius,
    borderCurve: "continuous",
    overflow: "hidden",
    experimental_backgroundImage: HOME.appCardPattern,
    boxShadow: HOME.appCardShine,
  },
  cardTop: { flexDirection: "row", alignItems: "center", gap: 6 },
  cardName: { flexShrink: 1, fontFamily: FONTS.semibold, fontSize: 17, lineHeight: 22, color: COLORS.bg },
  cardFigure: { fontFamily: FONTS.semibold, fontSize: 34, lineHeight: 38, letterSpacing: -0.8, color: COLORS.bg },
  cardCaption: { fontFamily: FONTS.medium, fontSize: 14, lineHeight: 18, color: COLORS.bg, opacity: 0.9 },
  pill: {
    marginTop: "auto",
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderCurve: "continuous",
    backgroundColor: COLORS.bg,
    alignItems: "center",
  },
  pillText: { fontFamily: FONTS.medium, fontSize: 13, lineHeight: 18, color: COLORS.ink },
});
