// Home's apps page, the first page of its pager and where Home opens (the Templates board's appsGrid, round 44): Messages
// on a light grey panel with a rounded foot, which carries on from the header's grey above it (TopSheet fades that grey
// out as the pager slides on); then "Apps" on the page's white over each app as a card in its palette, two a row, and
// the Add tile.
//
// An app's card: its palette's darkest step, the other four rippling in from its top-right corner; its line icon and
// name, one figure over its caption, and one action on a darker strip at its foot. Expenses: what's left today in whole
// ringgit ("RM 12 left today"), and "Add a spend". To-do: how many are still to do this week ("5 this week"), and "Add a
// to-do". Each add opens the app's add form straight over Home, in the app's own look. The card opens its app; the
// strip sits over its foot beside it, not in it, so a tap on the strip never opens the app too and VoiceOver reaches
// each. The Add tile: the colourless plus sticker (round 45) beside "Add an app" and "Pick a template", the cards'
// width across both columns; with an odd number of cards it's the square beside the last. It opens the Templates page.
//
// Messages' items are ./up-next.ts's (GET /api/home/now and each money app's figures); each card's figure is its
// template's words from the same read, To-do's week counted on the phone. When that read fails the panel says so,
// once, with Try Again.
import { useRouter } from "expo-router";
import { memo, useCallback, useMemo, useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";

import type { ResponseOf } from "@storelah/shared/api/contracts";

import { EntryDrawer, type DrawerTarget } from "@/features/record/RowDrawer";
import { useFlowToast } from "@/features/numbers/FlowToast";
import { failureText } from "@/lib/api/client";
import { useAppBundles, useApps } from "@/lib/api/queries/apps";
import { useHomeNow, type HomeNowResponse } from "@/lib/api/queries/home";
import { LINKS } from "@/lib/links";
import { Banner } from "@/ui/Banner";
import { Icon } from "@/ui/Icon";
import { PaletteRings } from "@/ui/PaletteRings";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Sticker } from "@/ui/Sticker";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, HOME, LookProvider, lookOf, RINGS, SPACE, useUpNextInk, type Palette } from "@/ui/tokens";

import { Messages } from "./Messages";
import { homeEntries } from "./today";
import { runsEngine, useTickDue, useUpNext, useWeekLeft } from "./up-next";

/** An app's card (the board's .appcard): 196 tall, radius 24, 12 apart, two a row. */
export const APP_CARD = { height: 196, radius: 24, gap: 12, padding: 16 };
/** The Add tile (`.appcards .appcard.add`): across both columns, 88 tall; the square beside the last card when odd. */
export const ADD_TILE = { wide: 88, sticker: { wide: 56, square: 64 } };
/** Its action's strip (the board's .ac-act): 44 high, 12 under the figure, at the card's foot inside its padding. */
const STRIP = { height: 44, top: 12 };
export const APPS_TITLE = "Apps";
export const ADD_AN_APP = "Add an app";
export const PICK_A_TEMPLATE = "Pick a template";
/** A card's add, by what it adds to. */
export const ADD_WORDS = { money: "Add a spend", todo: "Add a to-do" } as const;
export const THIS_WEEK = "this week";
/** The panel (`.hp-panel`): to the screen's edges, 20 under Messages, its foot 32 round. */
export const PANEL = { bottom: 20, radius: 32 };

type App = ResponseOf<"apps">["apps"][number];
type Card = HomeNowResponse["cards"][number];

const NO_APPS: App[] = [];
const ADD: DrawerTarget = { kind: "add" };

/** A money figure in whole ringgit, as Home's card shows it: "RM 12.40" reads "RM 12" (the board's Math.floor). */
export function wholeRinggit(figure: string | null): string | null {
  return figure?.replace(/^(-?RM [\d,]+)\.\d+$/, "$1") ?? null;
}

/** Whether the Add tile is the square beside the last card: an odd number of cards. */
export const addIsSquare = (cards: number) => cards % 2 === 1;

/** The app's line icon (the board's APP_ICON): Expenses' wallet, To-do's ticked box, else four squares. */
function AppLineIcon({ templateSlug }: { templateSlug: string | null }) {
  const stroke = {
    stroke: COLORS.paperInk,
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    fill: "none",
  } as const;
  if (templateSlug === "personal-finance") {
    return (
      <Svg width={22} height={22} viewBox="0 0 24 24">
        <Path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H17a1 1 0 0 1 1 1v2" {...stroke} />
        <Path d="M4 7.5V17a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1v-3" {...stroke} />
        <Path d="M20.5 10H17a2 2 0 0 0 0 4h3.5a.5.5 0 0 0 .5-.5v-3a.5.5 0 0 0-.5-.5Z" {...stroke} />
      </Svg>
    );
  }
  if (templateSlug === "todo") {
    return (
      <Svg width={22} height={22} viewBox="0 0 24 24">
        <Rect x={4} y={4} width={16} height={16} rx={4} {...stroke} />
        <Path d="m8.5 12.3 2.4 2.4 4.6-5" {...stroke} />
      </Svg>
    );
  }
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24">
      <Rect x={4} y={4} width={7} height={7} rx={2} {...stroke} />
      <Rect x={13} y={4} width={7} height={7} rx={2} {...stroke} />
      <Rect x={4} y={13} width={7} height={7} rx={2} {...stroke} />
      <Rect x={13} y={13} width={7} height={7} rx={2} {...stroke} />
    </Svg>
  );
}

/** A card's one action: its add on the darker strip at its foot, or the strip alone while its form's tables are read. */
type Action = { kind: "add"; label: string; onPress: () => void } | { kind: "wait" };

/**
 * One app as a card in its palette: its icon and name, its figure over its caption, and its one action. The card is the
 * button that opens the app; the action's strip lies over its foot as a sibling, a button of its own.
 */
const AppCard = memo(function AppCard({
  card,
  palette,
  figure,
  caption,
  action,
  width,
  onOpen,
}: {
  card: Card;
  palette: Palette;
  figure: string | null;
  caption: string | null;
  action: Action | null;
  width: number;
  onOpen: (slug: string) => void;
}) {
  return (
    <View style={{ width }}>
      <PressableScale
        onPress={() => onOpen(card.appSlug)}
        accessibilityRole="button"
        accessibilityLabel={[card.appName, figure && `${figure} ${caption ?? ""}`.trim()].filter(Boolean).join(", ")}
        accessibilityHint={`Opens ${card.appName}`}
        style={[
          styles.card,
          action ? styles.overStrip : null,
          { backgroundColor: palette.steps[0] },
          palette.shade ? { experimental_backgroundImage: palette.shade } : null,
        ]}
        testID={`home-app-card-${card.appSlug}`}
      >
        <PaletteRings colors={palette.steps.slice(1)} radii={RINGS.appCard} />
        <View style={styles.cardTop}>
          <AppLineIcon templateSlug={card.templateSlug} />
          <Text style={styles.cardName} numberOfLines={1}>
            {card.appName}
          </Text>
        </View>
        {figure ? (
          <View style={styles.cardFig}>
            <Text style={styles.cardFigure} numberOfLines={1} tabular testID={`home-app-figure-${card.appSlug}`}>
              {figure}
            </Text>
            {caption ? (
              <Text style={styles.cardCaption} numberOfLines={1}>
                {caption}
              </Text>
            ) : null}
          </View>
        ) : null}
      </PressableScale>
      {action ? <Strip action={action} palette={palette} slug={card.appSlug} /> : null}
    </View>
  );
});

/** A card's add on its strip; while its form's tables are read, the strip alone, taking no touches. */
function Strip({ action, palette, slug }: { action: Action; palette: Palette; slug: string }) {
  if (action.kind === "wait") {
    return <View pointerEvents="none" style={[styles.strip, { backgroundColor: palette.strip }]} />;
  }
  return (
    <PressableScale
      onPress={action.onPress}
      feedback="opacity"
      accessibilityRole="button"
      accessibilityLabel={action.label}
      style={[styles.strip, { backgroundColor: palette.strip }]}
      testID={`home-app-action-${slug}`}
    >
      <Text style={styles.stripWords} numberOfLines={1}>
        {action.label}
      </Text>
      <Icon name="add" size={18} tone="onStrong" strokeWidth={2} />
    </PressableScale>
  );
}

/** The Add tile: the plus beside "Add an app" and "Pick a template", across both columns; square when `square`. */
function AddTile({ width, square, onPress }: { width: number; square: boolean; onPress: () => void }) {
  return (
    <PressableScale
      onPress={onPress}
      haptic="light"
      accessibilityRole="button"
      accessibilityLabel={ADD_AN_APP}
      accessibilityHint={PICK_A_TEMPLATE}
      style={[styles.add, square ? [styles.addSquare, { width }] : styles.addWide]}
      testID="home-add-app"
    >
      {square ? null : (
        <View style={styles.addGo}>
          <Icon name="chevronRight" size={16} tone="ink3" />
        </View>
      )}
      <Sticker id="plus" size={square ? ADD_TILE.sticker.square : ADD_TILE.sticker.wide} testID="home-add-sticker" />
      <View style={[styles.addWords, square ? styles.addWordsSquare : null]}>
        <Text style={styles.addTitle} numberOfLines={1}>
          {ADD_AN_APP}
        </Text>
        <Text style={styles.addSub} numberOfLines={1}>
          {PICK_A_TEMPLATE}
        </Text>
      </View>
    </PressableScale>
  );
}

/** Home's first page. `appCount`: how many cards to hold room for while the page's read is on its way. */
export function AppsPage({ appCount }: { appCount: number }) {
  const router = useRouter();
  const ink = useUpNextInk();
  const { width } = useWindowDimensions();
  const apps = useApps().data?.apps ?? NO_APPS;
  const { data, isError, refetch } = useHomeNow();
  // One read feeds Messages and the cards: failed, the panel says so once, and only the Add tile is under "Apps".
  const failed = isError && !data;
  const items = useUpNext();
  const tick = useTickDue();
  // A card's add: the add form on the app's table, over Home. The form draws from the app's tables, so the page reads
  // each app's bundle that has an add and the strip waits for it; the drawer opens once, as the form, in the app's look.
  const [adding, setAdding] = useState<{ slug: string; table: string } | null>(null);
  const lister = apps.find((a) => a.templateSlug === "todo");
  const addSlugs = useMemo(() => apps.filter((a) => runsEngine(a) || a === lister).map((a) => a.slug), [apps, lister]);
  const bundles = useAppBundles(addSlugs);
  const bundleOf = (slug: string) => bundles[addSlugs.indexOf(slug)];
  const say = useFlowToast((s) => s.say);
  const open = useCallback((slug: string) => router.push(LINKS.app(slug)), [router]);
  const cardWidth = (width - 2 * SPACE.md - APP_CARD.gap) / 2;
  const today = data?.day ?? "";
  // To-do: its card counts what's left this week.
  const weekLeft = useWeekLeft(lister, today);
  const sheetApps = useMemo(() => apps.map((a) => ({ slug: a.slug, name: a.name })), [apps]);

  /** The add on a card's strip: the form on `table`, once the app's bundle is here. */
  const addAction = (slug: string, table: string, label: string): Action => {
    const read = bundleOf(slug);
    if (!read) return { kind: "wait" };
    const add = () => setAdding({ slug, table });
    // A failed read: the tap reads it again and opens the form once it's here, else says why.
    const retry = () => void read.refetch().then((r) => (r.data ? add() : say(failureText(r.error))));
    return read.data
      ? { kind: "add", label, onPress: add }
      : read.isError && !read.isFetching
        ? { kind: "add", label, onPress: retry }
        : { kind: "wait" };
  };

  const cardOf = (card: Card) => {
    const app = apps.find((a) => a.slug === card.appSlug);
    const palette = lookOf(card.templateSlug).palette;
    if (app && app === lister) {
      // Its first list, as To-do's own add opens on.
      const table = homeEntries({ app })?.table ?? app.collections[0]?.key;
      return {
        palette,
        figure: weekLeft === undefined ? null : String(weekLeft),
        caption: THIS_WEEK,
        action: table ? addAction(card.appSlug, table, ADD_WORDS.todo) : null,
      };
    }
    // Where "Add a spend" adds: the table its Home lists its entries from (`layout.home.entries`).
    const table = app && runsEngine(app) ? homeEntries({ app })?.table : undefined;
    const figure = wholeRinggit(card.figure);
    if (!table) return { palette, figure, caption: card.caption, action: null };
    return { palette, figure, caption: card.caption, action: addAction(card.appSlug, table, ADD_WORDS.money) };
  };

  const addingBundle = adding ? bundleOf(adding.slug)?.data : undefined;
  const cards = data?.cards ?? [];
  const shownCards = data ? cards.length : failed ? 0 : Math.max(1, appCount);

  return (
    <View testID="home-apps-page">
      <View style={[styles.panel, { backgroundColor: ink.panel }]} testID="home-apps-panel">
        {failed ? (
          <View style={styles.failed}>
            <Banner
              tone="bad"
              title="Home did not load"
              message="Check your connection, then try again."
              action={{ label: "Try Again", onPress: () => void refetch() }}
              testID="home-apps-error"
            />
          </View>
        ) : (
          <Messages items={items} apps={sheetApps} onOpen={open} onTick={tick} />
        )}
      </View>
      <Text variant="sectionTitle" style={styles.title} accessibilityRole="header" testID="home-apps-title">
        {APPS_TITLE}
      </Text>
      <View style={styles.cards} testID="home-app-cards">
        {data
          ? cards.map((card) => (
              <AppCard key={card.appSlug} card={card} width={cardWidth} onOpen={open} {...cardOf(card)} />
            ))
          : failed
            ? null
            : Array.from({ length: shownCards }, (_, i) => (
                <Skeleton key={i} width={cardWidth} height={APP_CARD.height} radius={APP_CARD.radius} />
              ))}
        <AddTile width={cardWidth} square={addIsSquare(shownCards)} onPress={() => router.push(LINKS.templates)} />
      </View>
      {adding && addingBundle ? (
        <LookProvider look={lookOf(addingBundle.app.templateSlug)}>
          <EntryDrawer bundle={addingBundle} table={adding.table} target={ADD} onClose={() => setAdding(null)} />
        </LookProvider>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // `.hp-panel`: bled to the screen's edges, 20 under Messages, its foot 32 round.
  panel: {
    marginHorizontal: -SPACE.md,
    paddingHorizontal: SPACE.md,
    paddingBottom: PANEL.bottom,
    borderBottomLeftRadius: PANEL.radius,
    borderBottomRightRadius: PANEL.radius,
    borderCurve: "continuous",
  },
  failed: { paddingTop: 12 },
  // `.apps-hrow`: 18 under the panel; `.appcards` 4 under it.
  title: { marginTop: 18 },
  cards: { flexDirection: "row", flexWrap: "wrap", gap: APP_CARD.gap, paddingTop: 4, paddingBottom: 12 },
  card: {
    height: APP_CARD.height,
    padding: APP_CARD.padding,
    gap: 6,
    borderRadius: APP_CARD.radius,
    borderCurve: "continuous",
    overflow: "hidden",
    boxShadow: HOME.appCardShine,
  },
  // Room at the foot for the strip that lies over it, 12 under the figure.
  overStrip: { paddingBottom: APP_CARD.padding + STRIP.height + STRIP.top },
  cardTop: { flexDirection: "row", alignItems: "center", gap: 7, paddingRight: 24 },
  cardName: {
    flexShrink: 1,
    fontFamily: FONTS.semibold,
    fontSize: 20,
    lineHeight: 25,
    letterSpacing: -0.2,
    color: COLORS.paperInk,
  },
  cardFig: { marginTop: "auto" },
  cardFigure: { fontFamily: FONTS.semibold, fontSize: 40, lineHeight: 44, letterSpacing: -1, color: COLORS.paperInk },
  cardCaption: { fontFamily: FONTS.medium, fontSize: 14, lineHeight: 18, color: COLORS.paperInk, opacity: 0.9 },
  strip: {
    position: "absolute",
    left: APP_CARD.padding,
    right: APP_CARD.padding,
    bottom: APP_CARD.padding,
    height: STRIP.height,
    paddingLeft: 14,
    paddingRight: 12,
    borderRadius: 14,
    borderCurve: "continuous",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  stripWords: { flexShrink: 1, fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 20, color: COLORS.paperInk },
  // `.appcard.add`: the page's grey, no shine, radius 24.
  add: {
    padding: APP_CARD.padding,
    borderRadius: APP_CARD.radius,
    borderCurve: "continuous",
    backgroundColor: COLORS.surface,
  },
  // Across both columns, 88 tall: the plus left, its words beside it, the chevron at the top right.
  addWide: { width: "100%", height: ADD_TILE.wide, flexDirection: "row", alignItems: "center", gap: 16 },
  // The square beside the last card: the plus over its words, centred.
  addSquare: { height: APP_CARD.height, alignItems: "center", justifyContent: "center", gap: 8 },
  addGo: { position: "absolute", top: 16, right: 16 },
  addWords: { flexShrink: 1, minWidth: 0, paddingRight: 24 },
  addWordsSquare: { alignItems: "center", paddingRight: 0 },
  addTitle: { fontFamily: FONTS.semibold, fontSize: 17, lineHeight: 22, letterSpacing: -0.2, color: COLORS.ink },
  addSub: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20, color: COLORS.ink2 },
});
