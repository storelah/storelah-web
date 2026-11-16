// Home's apps page, the first page of its pager and where Home opens (`poc.html` v70 appsGrid): Up next on a light grey
// panel with a rounded foot, which carries on from the header's grey above it (TopSheet fades that grey out as the
// pager slides on); then "Apps" over each app as a card in its palette, two a row, and an Add card.
//
// An app's card: its palette's darkest step, the other four rippling in from its top-right corner; its line icon and
// name, one figure over its caption, and one action on a darker strip at its foot. Expenses: what's left today, and
// "Add a spend" opening the add form on its spending. To-do: how many are due on the nearest day with any (today, else
// tomorrow, else the next date; never overdue), and that day's first to-do with a ring that ticks it, else "Open list".
// The card opens its app. The Add card: a small moving picture over "Add an app", opening the Templates page.
//
// Up next's items are ./up-next.ts's (GET /api/home/now and each money app's figures); each card's figure is its
// template's words from the same read, To-do's day worked out on the phone.
import { useRouter } from "expo-router";
import { memo, useCallback, useState } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { dayWords } from "@storelah/shared/notify/up-next";

import { RowDrawer } from "@/features/record/RowDrawer";
import { useAppBundle, useApps } from "@/lib/api/queries/apps";
import { useHomeNow, type HomeNowResponse } from "@/lib/api/queries/home";
import { useSession } from "@/lib/auth/session";
import { LINKS } from "@/lib/links";
import { Banner } from "@/ui/Banner";
import { EmptyArt } from "@/ui/EmptyArt";
import { Icon } from "@/ui/Icon";
import { PaletteRings } from "@/ui/PaletteRings";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, HOME, lookOf, RINGS, SPACE, useUpNextInk, type Palette } from "@/ui/tokens";

import { UpNext } from "./UpNext";
import { runsEngine, useNearestDay, useTickDue, useUpNext, type NearestDay, type Tickable } from "./up-next";

/** An app's card (`poc.html` .appcard): 196 tall, radius 24, 12 apart, two a row. */
export const APP_CARD = { height: 196, radius: 24, gap: 12, padding: 16 };
export const APPS_TITLE = "Apps";
export const ADD_AN_APP = "Add an app";
/** The panel's foot (`poc.html` .hp-panel): 32 round, 24 under Up next's stack, 12 over it. */
export const PANEL = { top: 12, bottom: 24, radius: 32 };

type App = ResponseOf<"apps">["apps"][number];
type Card = HomeNowResponse["cards"][number];

const NO_APPS: App[] = [];
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** The table an app's Home lists its entries from (`layout.home.entries.table`): where "Add a spend" adds. */
const entriesTable = (app: App | undefined): string | null => {
  const layout = isObject(app?.config) ? app.config.layout : undefined;
  const home = isObject(layout) ? layout.home : undefined;
  const entries = isObject(home) ? home.entries : undefined;
  return isObject(entries) && typeof entries.table === "string" ? entries.table : null;
};
const paletteOf = (apps: readonly App[]) => (slug: string) =>
  lookOf(apps.find((a) => a.slug === slug)?.templateSlug).palette;

/** The app's line icon (`poc.html` APP_ICON): Expenses' wallet, To-do's ticked box, else four squares. */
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

/** A card's one action: the darker strip at its foot. */
type Action =
  | { kind: "add"; onPress: () => void }
  | { kind: "tick"; title: string; onPress: () => void }
  | { kind: "open"; onPress: () => void }
  | { kind: "wait" };

/** One app as a card in its palette: its icon and name, its figure over its caption, and its one action. */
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
    <PressableScale
      onPress={() => onOpen(card.appSlug)}
      accessibilityRole="button"
      accessibilityLabel={[card.appName, figure && `${figure} ${caption ?? ""}`.trim()].filter(Boolean).join(", ")}
      accessibilityHint={`Opens ${card.appName}`}
      style={[
        styles.card,
        { width, backgroundColor: palette.steps[0] },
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
      {action ? <Strip action={action} palette={palette} slug={card.appSlug} /> : null}
    </PressableScale>
  );
});

function Strip({ action, palette, slug }: { action: Action; palette: Palette; slug: string }) {
  if (action.kind === "wait") return <View style={[styles.strip, { backgroundColor: palette.strip }]} />;
  const label = action.kind === "add" ? "Add a spend" : action.kind === "tick" ? action.title : "Open list";
  return (
    <Pressable
      onPress={action.onPress}
      accessibilityRole="button"
      accessibilityLabel={action.kind === "tick" ? `Mark done: ${action.title}` : label}
      style={({ pressed }) => [
        styles.strip,
        action.kind === "tick" ? styles.stripFirst : null,
        { backgroundColor: palette.strip, opacity: pressed ? 0.8 : 1 },
      ]}
      testID={`home-app-action-${slug}`}
    >
      {action.kind === "tick" ? <View style={styles.ring} /> : null}
      <Text style={styles.stripWords} numberOfLines={1}>
        {label}
      </Text>
      {action.kind === "add" ? <Icon name="add" size={18} tone="onStrong" strokeWidth={2} /> : null}
      {action.kind === "open" ? <Icon name="chevronRight" size={18} tone="onStrong" strokeWidth={2} /> : null}
    </Pressable>
  );
}

/** To-do's figure, caption and action from its nearest day. */
function dayCard(
  day: NearestDay | undefined,
  today: string,
  tick: (t: Tickable) => void,
  open: () => void,
): { figure: string | null; caption: string | null; action: Action } | null {
  if (day === undefined) return null;
  if (day === null) return { figure: "0", caption: "due today", action: { kind: "open", onPress: open } };
  const first = day.todos[0];
  return {
    figure: String(day.todos.length),
    caption: `due ${dayWords(day.day, today)}`,
    action: { kind: "tick", title: first.title, onPress: () => tick(first.tick) },
  };
}

/** The Add card: a small moving picture over "Add an app", opening the Templates page. */
function AddCard({ width, onPress }: { width: number; onPress: () => void }) {
  return (
    <PressableScale
      onPress={onPress}
      haptic="light"
      accessibilityRole="button"
      accessibilityLabel={ADD_AN_APP}
      accessibilityHint="Opens the templates"
      style={[styles.card, styles.add, { width }]}
      testID="home-add-app"
    >
      <EmptyArt kind="add" width={128} />
      <Text style={styles.addWords} numberOfLines={1}>
        {ADD_AN_APP}
      </Text>
    </PressableScale>
  );
}

/** "Add a spend": the add form on the app's spending, over Home. */
function AddSpend({ slug, table, onClose }: { slug: string; table: string; onClose: () => void }) {
  const { data: bundle } = useAppBundle(slug);
  const { state } = useSession();
  const col = bundle?.collections.find((c) => c.key === table);
  if (!bundle || !col) return null;
  return <RowDrawer bundle={bundle} col={col} target={{ kind: "add" }} canEdit={state === "ready"} onClose={onClose} />;
}

/** Home's first page. `appCount`: how many cards to hold room for while the page's read is on its way. */
export function AppsPage({ appCount }: { appCount: number }) {
  const router = useRouter();
  const ink = useUpNextInk();
  const { width } = useWindowDimensions();
  const apps = useApps().data?.apps ?? NO_APPS;
  const { data, isError, refetch } = useHomeNow();
  const up = useUpNext();
  const tick = useTickDue();
  const [adding, setAdding] = useState<{ slug: string; table: string } | null>(null);
  const open = useCallback((slug: string) => router.push(LINKS.app(slug)), [router]);
  const cardWidth = (width - 2 * SPACE.md - APP_CARD.gap) / 2;
  const today = data?.day ?? "";
  // To-do: its card counts its nearest day.
  const lister = apps.find((a) => a.templateSlug === "todo");
  const nearest = useNearestDay(lister, data?.entries, today);

  const cardOf = (card: Card) => {
    const app = apps.find((a) => a.slug === card.appSlug);
    const palette = lookOf(card.templateSlug).palette;
    if (app && app === lister) {
      const day = dayCard(
        nearest,
        today,
        (t) => void tick(t),
        () => open(card.appSlug),
      );
      return {
        palette,
        figure: day?.figure ?? null,
        caption: day?.caption ?? null,
        action: day?.action ?? { kind: "wait" as const },
      };
    }
    const table = app && runsEngine(app) ? entriesTable(app) : null;
    const action: Action | null = table
      ? { kind: "add", onPress: () => setAdding({ slug: card.appSlug, table }) }
      : null;
    return { palette, figure: card.figure, caption: card.caption, action };
  };

  return (
    <View testID="home-apps-page">
      <View style={[styles.panel, { backgroundColor: ink.panel }]} testID="home-apps-panel">
        {up.isError ? (
          <Banner
            tone="bad"
            title="Up next did not load"
            message="Check your connection, then try again."
            action={{ label: "Try Again", onPress: up.refetch }}
            testID="home-apps-error"
          />
        ) : (
          <UpNext items={up.items} paletteOf={paletteOf(apps)} onOpen={open} onTick={tick} />
        )}
      </View>
      <Text style={styles.title} accessibilityRole="header" testID="home-apps-title">
        {APPS_TITLE}
      </Text>
      <View style={styles.cards} testID="home-app-cards">
        {data
          ? (data.cards ?? []).map((card) => (
              <AppCard key={card.appSlug} card={card} width={cardWidth} onOpen={open} {...cardOf(card)} />
            ))
          : isError
            ? null
            : Array.from({ length: Math.max(1, appCount) }, (_, i) => (
                <Skeleton key={i} width={cardWidth} height={APP_CARD.height} radius={APP_CARD.radius} />
              ))}
        <AddCard width={cardWidth} onPress={() => router.push(LINKS.templates)} />
      </View>
      {isError && !data ? (
        <Banner
          tone="bad"
          title="Your apps' cards did not load"
          message="Check your connection, then try again."
          action={{ label: "Try Again", onPress: () => void refetch() }}
        />
      ) : null}
      {adding ? <AddSpend slug={adding.slug} table={adding.table} onClose={() => setAdding(null)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // `.hp-panel`: bled to the screen's edges, 12 over Up next and 24 under its stack, its foot 32 round.
  panel: {
    marginHorizontal: -SPACE.md,
    paddingHorizontal: SPACE.md,
    paddingTop: PANEL.top,
    paddingBottom: PANEL.bottom,
    borderBottomLeftRadius: PANEL.radius,
    borderBottomRightRadius: PANEL.radius,
    borderCurve: "continuous",
  },
  // `.apps-h`: 20/25 semibold, 22 under the panel, 12 over the cards.
  title: {
    marginTop: 22,
    fontFamily: FONTS.semibold,
    fontSize: 20,
    lineHeight: 25,
    letterSpacing: -0.2,
    color: COLORS.ink,
  },
  cards: { flexDirection: "row", flexWrap: "wrap", gap: APP_CARD.gap, paddingTop: 12, paddingBottom: 12 },
  card: {
    height: APP_CARD.height,
    padding: APP_CARD.padding,
    gap: 6,
    borderRadius: APP_CARD.radius,
    borderCurve: "continuous",
    overflow: "hidden",
    boxShadow: HOME.appCardShine,
  },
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
    height: 44,
    marginTop: 12,
    paddingLeft: 14,
    paddingRight: 12,
    borderRadius: 14,
    borderCurve: "continuous",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  stripFirst: { justifyContent: "flex-start", paddingLeft: 12 },
  stripWords: { flexShrink: 1, fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 20, color: COLORS.paperInk },
  ring: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: COLORS.paperInk, opacity: 0.9 },
  // `.appcard.add`: the page's grey, no shine, its picture over its words.
  add: { backgroundColor: COLORS.surface, boxShadow: undefined, alignItems: "center", justifyContent: "center" },
  addWords: { fontFamily: FONTS.semibold, fontSize: 17, lineHeight: 22, color: COLORS.ink },
});
