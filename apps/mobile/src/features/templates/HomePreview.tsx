// The template page's phone (`poc.html` `.preview-phone`, homeInner(true), tdHomePreview): Home at half size in a small
// dark frame. A template with a Home card (Expenses, board v103 `SCREENS.template`) shows the Shelf as Home draws it
// with every Storelah template on it: the wordmark, the reminders line, this app's poster with its figure from the
// preview's facts and To-do's beside it (the Templates tile after them), the dots, and Recently added with its search
// circle and its newest rows. The count, To-do's figure and the rows come from the templates' samples (./shelf-sample.ts). To-do's is its Home alone (tdHomePreview): its name, its first card
// (the week, in its Schedule card) and "Open", and on the paper its Recently added, its five newest, each worded from
// when the sample says it was added. Nothing in it can be tapped, and it reads as one picture. It is in the template's
// own look: To-do's week and receipt in its orange.
import { memo, useMemo } from "react";
import { StyleSheet, View } from "react-native";

import { wireToday } from "@storelah/shared/blocks/pages";
import { formatValue } from "@storelah/shared/format";
import type { MoneyFacts } from "@storelah/shared/money/values";
import { today as todayOf } from "@storelah/shared/money/values";
import { cardOf } from "@storelah/shared/notify/evaluate";
import { previewOverview, previewRecords, wireCollection } from "@storelah/shared/templates/preview-overview";
import { previewTables } from "@storelah/shared/templates/preview-data";
import type { TemplateSpec } from "@storelah/shared/templates/spec";
import { activeTheme } from "@storelah/shared/theme/palettes";

import { ADD_WORDS } from "@/features/home/AppsPage";
import { RECENTLY_ADDED } from "@/features/home/recent";
import { RecentLine } from "@/features/home/RecentlyAdded";
import { RemindersLine } from "@/features/home/RemindersLine";
import { RecentRow } from "@/features/home/RecentRow";
import { Shelf, type ShelfApp } from "@/features/home/Shelf";
import { dayWord, homeDate, homeOrder, recentList, type RecentItem } from "@/features/home/today";
import { HOME_HEAD, SHELF, SPHERE, WORDMARK } from "@/features/home/layout";
import { TornTop } from "@/features/home/TodayCard";
import { GlanceContext } from "@/renderer/glance";
import { CardBoundary, Problem } from "@/renderer/Problem";
import { viewFor, type Collection, type RenderCtx } from "@/renderer/views";
import { LogoSphere, Wordmark } from "@/ui/BrandMarks";
import { Icon } from "@/ui/Icon";
import { Text } from "@/ui/Text";
import {
  AppThemeProvider,
  COLORS,
  HOME_TEXT,
  LookProvider,
  lookOf,
  PaperInkProvider,
  PREVIEW_ISLAND,
  RADII,
  SPACE,
  useShelfInk,
  useTheme,
  useThemedStyles,
  type ThemeLook,
} from "@/ui/tokens";

import { sampleRecent, sampleReminders, todoSamplePoster, todoSampleSpec } from "./shelf-sample";

const SCALE = 0.5;
const PHONE = { width: 172, border: 5, screen: 300, inner: 324 };
const ROWS = 6;
/** Recently added's rows on the template page (`poc.html` tdRecentList(true)). */
const RECENT_ROWS = 5;
/** Recently added's rows on the sample Shelf: the most its half-size phone can show of them. */
const SHELF_RECENT_ROWS = 3;
/** The sample's moment, the prototype's 9:41 on its day (templates/todo-sample.ts): how long ago its rows were added. */
const SAMPLE_CLOCK = "09:41";
/** The prototype's two apps, Expenses' first, as dots (`poc.html` homeDots). */
const DOTS = [true, false];

function Arrow({ name, off }: { name: "back" | "chevronRight"; off?: boolean }) {
  const themed = useThemedStyles(makeThemed);
  return (
    <View style={[styles.arrow, themed.arrow, off ? styles.arrowOff : null]}>
      <Icon name={name} size={20} tone="ink" />
    </View>
  );
}

const noop = () => {};

/**
 * This template's poster on the Shelf, as Home draws it (AppsPage posterOf): its Home card's figure and caption worked
 * out from the preview's facts ("RM 9.50 spent today" on Aina's sample day, as the board). Null for a template with no Home card or no
 * facts.
 */
export function previewPoster(spec: TemplateSpec, templateSlug: string): ShelfApp | null {
  const card = spec.layout?.home?.card;
  const facts = (spec.preview?.facts ?? null) as MoneyFacts | null;
  if (!card || !facts || spec.layout?.home?.recent) return null;
  const said = cardOf(card, { now: wireToday(todayOf(facts)), due: {}, currency: facts.state.currency });
  return {
    slug: templateSlug,
    name: spec.app.name,
    templateSlug,
    figure: said.figure,
    caption: said.caption,
    action: null,
  };
}

/**
 * The Shelf at half size (board v103 `homeInner(true)`): the wordmark, the reminders line, this template's poster and
 * To-do's (each with its "+"), the dots, then Recently added's head and its newest rows, from the samples.
 */
function ShelfPreview({ spec, poster, today }: { spec: TemplateSpec; poster: ShelfApp; today: string }) {
  const theme = useTheme();
  const ink = useShelfInk();
  const shelf = useMemo(() => {
    const facts = (spec.preview?.facts ?? null) as MoneyFacts | null;
    const own = { ...poster, action: { kind: "add" as const, label: ADD_WORDS.money, onPress: noop } };
    const todo = { ...todoSamplePoster(today), action: { kind: "add" as const, label: ADD_WORDS.todo, onPress: noop } };
    const templates = [
      { spec, slug: poster.slug },
      { spec: todoSampleSpec(today), slug: todo.slug },
    ];
    return {
      apps: [own, todo],
      reminders: sampleReminders(today, facts, spec.app.name),
      rows: sampleRecent(templates, today, SHELF_RECENT_ROWS),
    };
  }, [spec, poster, today]);
  return (
    <View style={styles.shelfPage} testID="template-phone-shelf">
      <View style={styles.wordmark}>
        <Wordmark height={WORDMARK.height} />
      </View>
      <View style={styles.reminders}>
        <RemindersLine count={shelf.reminders} />
      </View>
      <Shelf apps={shelf.apps} waiting={false} onOpen={noop} onTemplates={noop} />
      <View style={styles.recentHead}>
        <Text variant="sectionHeading" numberOfLines={1}>
          {RECENTLY_ADDED}
        </Text>
        <View style={[styles.searchCircle, { backgroundColor: theme.ink.surface }]}>
          <Icon name="search" size={20} tone="ink" />
        </View>
      </View>
      <View style={styles.recentRows}>
        {shelf.rows.map((row, i) => (
          <RecentLine
            key={row.id}
            row={row}
            ink={ink}
            onOpen={noop}
            first={i === 0}
            testID={`template-phone-recent-${i}`}
          />
        ))}
      </View>
    </View>
  );
}

function HomePreviewImpl({
  spec,
  today,
  memoKey,
  templateSlug,
}: {
  spec: TemplateSpec;
  today: string;
  memoKey: string;
  /** The template's own slug, whose look it is drawn in. */
  templateSlug: string;
}) {
  const date = homeDate(today);
  const look = lookOf(templateSlug);
  const themed = useThemedStyles(makeThemed);
  const poster = useMemo(() => previewPoster(spec, templateSlug), [spec, templateSlug]);
  const entries = spec.layout?.home?.entries;
  const theme = activeTheme({ color: spec.app.color ?? null, themed: spec.app.themed ?? true });
  const card = useMemo(() => {
    const cards = previewOverview(spec, today, { memoKey });
    // Home's first card: a card, not the sentence above it, which a template's phone leaves out (`poc.html` homeCards).
    const onHome = cards
      .filter((c) => homeOrder(c.comp) !== null && isCard(c.comp))
      .sort((a, b) => homeOrder(a.comp)! - homeOrder(b.comp)!);
    return onHome[0] ?? cards[0] ?? null;
  }, [spec, today, memoKey]);
  const recent = useMemo((): RecentItem[] | null => {
    const shape = spec.layout?.home?.recent;
    const lists = spec.layout?.lists;
    if (!shape || !lists) return null;
    const tables = previewTables(spec, previewRecords(spec, today), today);
    const read = lists.flatMap((key) => {
      const table = tables.get(key);
      if (!table) return [];
      const rows = table.entries.map((e) => ({
        id: e.id,
        seq: e.seq,
        data: e.data,
        source: "form",
        createdAt: new Date(e.created).toISOString(),
      }));
      return [{ col: wireCollection(table.col) as Collection, rows }];
    });
    const now = Date.parse(`${today}T${SAMPLE_CLOCK}:00+08:00`);
    return recentList(shape, read, today, now).slice(0, RECENT_ROWS);
  }, [spec, today]);
  const rows = useMemo(() => {
    if (!entries) return { list: [], count: 0, col: null };
    const table = previewTables(spec, previewRecords(spec, today), today).get(entries.table);
    if (!table) return { list: [], count: 0, col: null };
    const collection = wireCollection(table.col) as Collection;
    // Newest first, and within a day the latest entry first, as Home's own Entries are.
    const sorted = [...table.entries].sort((a, b) => b.at - a.at || b.seq - a.seq);
    const { value: shows } = entries;
    const money = shows[0];
    return {
      count: sorted.length,
      col: collection,
      list: sorted.slice(0, ROWS).map((e, i) => {
        const field = collection.fields.find((f) => f.key === money?.field);
        const value = field ? e.data[field.key] : null;
        return {
          key: `${i}-${e.at}`,
          title: String(e.data[entries.title] ?? ""),
          day: dayWord(String(e.data[entries.day] ?? ""), today),
          amount: field && value != null ? formatValue(value, field) : "",
        };
      }),
    };
  }, [spec, today, entries]);

  const node = (() => {
    if (!card) return null;
    if (!card.result.ok) return <Problem message={card.result.error} />;
    const view = viewFor(card.comp.type);
    if (!view || !card.col) return null;
    const collection = wireCollection(card.col) as Collection;
    const ctx: RenderCtx<unknown> = {
      componentId: card.comp.id,
      slug: "",
      title: card.comp.title,
      config: card.comp.config,
      col: collection,
      today,
      colors: theme?.chart,
      field: (k) => (k ? collection.fields.find((x) => x.key === k) : undefined),
      filters: [],
      f: [],
    };
    return (
      <CardBoundary title={card.comp.title}>
        <view.Render data={card.result.data} ctx={ctx} />
      </CardBoundary>
    );
  })();

  return (
    <LookProvider look={look}>
      <View
        style={[styles.phone, themed.frame]}
        accessible
        accessibilityRole="image"
        accessibilityLabel={`${spec.app.name} on Home`}
        pointerEvents="none"
        testID="template-phone"
      >
        <View style={[styles.screen, themed.screen]} testID="template-phone-screen">
          {poster ? (
            <View style={styles.inner}>
              <ShelfPreview spec={spec} poster={poster} today={today} />
            </View>
          ) : (
            <View style={styles.inner}>
              <View style={styles.sheet}>
                <View style={styles.top}>
                  <View style={styles.title}>
                    <LogoSphere size={SPHERE} />
                    <Text style={HOME_TEXT.name} numberOfLines={1}>
                      {spec.app.name}
                    </Text>
                  </View>
                  {/* To-do's phone is its Home alone (`poc.html` tdHomePreview): no ‹ › and no dots. */}
                  {recent ? null : (
                    <View style={styles.arrows}>
                      <Arrow name="back" off />
                      <Arrow name="chevronRight" />
                    </View>
                  )}
                </View>
                <Text style={[styles.date, themed.date]} numberOfLines={1}>{`${date.weekday}, ${date.date}`}</Text>
                <AppThemeProvider theme={theme}>
                  <GlanceContext.Provider value>
                    <View style={styles.card}>{node}</View>
                  </GlanceContext.Provider>
                </AppThemeProvider>
                <View style={styles.foot}>
                  <View style={styles.footSide} />
                  {recent ? null : (
                    <View style={styles.dots}>
                      {DOTS.map((on, i) => (
                        <View key={i} style={[styles.dot, on ? themed.dotOn : themed.dot]} />
                      ))}
                    </View>
                  )}
                  <View style={[styles.footSide, styles.open]}>
                    <Text style={HOME_TEXT.open} tone="ink2">
                      Open
                    </Text>
                    <Icon name="chevronRight" size={16} tone="ink2" />
                  </View>
                </View>
              </View>
              <TornTop />
              {recent ? (
                <View style={[styles.paper, { backgroundColor: look.paper }]}>
                  <View style={styles.head}>
                    <Text style={[HOME_TEXT.entries, styles.paperInk]}>{spec.layout?.home?.recent?.heading}</Text>
                  </View>
                  <PaperInkProvider>
                    {recent.map((item, i) => (
                      <RecentRow key={item.id} item={item} line={i > 0} />
                    ))}
                  </PaperInkProvider>
                </View>
              ) : (
                <View style={[styles.paper, { backgroundColor: look.paper }]}>
                  <View style={styles.head}>
                    <Text style={[HOME_TEXT.entries, styles.paperInk]}>Entries</Text>
                    <View style={styles.count}>
                      <Text style={[HOME_TEXT.count, styles.paperInk3]} tabular>
                        {String(rows.count)}
                      </Text>
                      <Icon name="chevronRight" size={18} tone="onStrong" strokeWidth={1.7} />
                    </View>
                  </View>
                  {rows.list.map((row) => (
                    <View key={row.key} style={styles.row}>
                      <View style={styles.rowText}>
                        <Text style={[HOME_TEXT.row, styles.paperInk]} numberOfLines={1}>
                          {row.title}
                        </Text>
                        <Text style={[HOME_TEXT.day, styles.paperInk3]} numberOfLines={1}>
                          {row.day}
                        </Text>
                      </View>
                      <Text style={[HOME_TEXT.row, styles.paperInk]} tabular numberOfLines={1}>
                        {row.amount}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}
        </View>
        <View style={styles.island} />
      </View>
    </LookProvider>
  );
}

export const HomePreview = memo(HomePreviewImpl);

/**
 * Whether a component draws a card: anything but the pay month's sentence (a `blocks` tree with a `sentence` in it). To-do's
 * week has no `card` block of its own since revision 5, and is still Home's first.
 */
function isCard(comp: { type: string; config: unknown }): boolean {
  if (comp.type !== "blocks") return true;
  const has = (node: unknown): boolean => {
    const n = node as { b?: unknown; kids?: unknown[] } | null;
    return !!n && (n.b === "sentence" || (Array.isArray(n.kids) && n.kids.some(has)));
  };
  return !has((comp.config as { tree?: unknown } | null)?.tree);
}

const styles = StyleSheet.create({
  phone: {
    alignSelf: "center",
    width: PHONE.width,
    padding: PHONE.border,
    borderRadius: 30,
  },
  screen: { height: PHONE.screen, borderRadius: 25, overflow: "hidden" },
  inner: { width: PHONE.inner, transform: [{ scale: SCALE }], transformOrigin: "left top" },
  island: {
    position: "absolute",
    top: 11,
    left: PHONE.width / 2 - 23,
    width: 46,
    height: 13,
    borderRadius: 7,
    backgroundColor: PREVIEW_ISLAND,
  },
  sheet: { paddingTop: 36, paddingHorizontal: SPACE.md },
  // Home's `.hhead` at half size under the frame's island, then the Shelf, then `.rr-hrow` (44, the search circle 44).
  shelfPage: { paddingTop: 44 },
  wordmark: { height: WORDMARK.line, justifyContent: "center", paddingHorizontal: SHELF.gutter },
  // `.dofirst.wv`: 22 under the wordmark's row, in the page's gutter (AppsPage's reminders).
  reminders: { marginTop: 22, paddingHorizontal: SHELF.gutter },
  recentHead: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingTop: 6,
    paddingHorizontal: SHELF.gutter,
  },
  // `.rr-hrow`'s 12 over the first row, in the page's gutter.
  recentRows: { paddingTop: 12, paddingHorizontal: SHELF.gutter },
  searchCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingTop: HOME_HEAD.padTop,
  },
  title: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10 },
  arrows: { flexDirection: "row", gap: SPACE.sm },
  arrow: {
    width: HOME_HEAD.arrow,
    height: HOME_HEAD.arrow,
    borderRadius: RADII.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  arrowOff: { opacity: 0.35 },
  date: HOME_TEXT.date,
  card: { marginTop: HOME_HEAD.pageTop },
  foot: { flexDirection: "row", alignItems: "center", height: 44 },
  footSide: { flex: 1 },
  dots: { flexDirection: "row", gap: 15 },
  dot: { width: 7, height: 7, borderRadius: RADII.pill },
  open: { flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 2 },
  paper: { minHeight: 300, paddingBottom: SPACE.md },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginHorizontal: SPACE.md,
    paddingTop: 12,
    paddingBottom: 10,
  },
  count: { flexDirection: "row", alignItems: "center", gap: SPACE.xs },
  row: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    paddingHorizontal: SPACE.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.paperLine,
  },
  rowText: { flex: 1, minWidth: 0 },
  paperInk: { color: COLORS.paperInk },
  paperInk3: { color: COLORS.paperInk3 },
});

// Colour only, one set per scheme (useThemedStyles): the little phone's frame (`--frame`) and screen (`--bg`), the old
// Home's arrows, date and dots in the page's neutrals. The receipt keeps its look's colour in both.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    frame: { backgroundColor: t.frame },
    screen: { backgroundColor: t.ink.bg },
    arrow: { backgroundColor: t.ink.surface },
    date: { color: t.ink.ink3 },
    dot: { backgroundColor: t.ink.lineStrong },
    dotOn: { backgroundColor: t.ink.ink },
  });
