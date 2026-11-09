// The template page's phone (`poc.html` `.preview-phone`, homeInner(true), tdHomePreview): Home at half size in a small
// dark frame, on this template's own app alone: the logo and name, the date, its first card from the preview's facts,
// the dots and "Open", and on the paper Entries from the sample rows, or To-do's Recently added, its five newest, each
// worded from when the sample says it was added. To-do's is its Home alone, with no ‹ › and no dots (tdHomePreview).
// Nothing in it can be tapped, and it reads as one picture. It is in the template's own look: To-do's week and receipt
// in its orange.
import { memo, useMemo } from "react";
import { StyleSheet, View } from "react-native";

import { formatValue } from "@storelah/shared/format";
import { previewOverview, previewRecords, wireCollection } from "@storelah/shared/templates/preview-overview";
import { previewTables } from "@storelah/shared/templates/preview-data";
import type { TemplateSpec } from "@storelah/shared/templates/spec";
import { activeTheme } from "@storelah/shared/theme/palettes";

import { RecentRow } from "@/features/home/RecentRow";
import { dayWord, homeDate, recentList, type RecentItem } from "@/features/home/today";
import { HOME_HEAD, SPHERE } from "@/features/home/layout";
import { TornTop } from "@/features/home/TodayCard";
import { GlanceContext } from "@/renderer/glance";
import { CardBoundary, Problem } from "@/renderer/Problem";
import { viewFor, type Collection, type RenderCtx } from "@/renderer/views";
import { LogoSphere } from "@/ui/BrandMarks";
import { Icon } from "@/ui/Icon";
import { Text } from "@/ui/Text";
import {
  AppThemeProvider,
  COLORS,
  HOME_TEXT,
  LookProvider,
  lookOf,
  PaperInkProvider,
  PREVIEW_FRAME,
  RADII,
  SPACE,
} from "@/ui/tokens";

const SCALE = 0.5;
const PHONE = { width: 172, border: 5, screen: 300, inner: 324 };
const ROWS = 6;
/** Recently added's rows on the template page (`poc.html` tdRecentList(true)). */
const RECENT_ROWS = 5;
/** The sample's moment, the prototype's 9:41 on its day (templates/todo-sample.ts): how long ago its rows were added. */
const SAMPLE_CLOCK = "09:41";
/** The prototype's two apps, Expenses' first, as dots (`poc.html` homeDots). */
const DOTS = [true, false];

function Arrow({ name, off }: { name: "back" | "chevronRight"; off?: boolean }) {
  return (
    <View style={[styles.arrow, off ? styles.arrowOff : null]}>
      <Icon name={name} size={20} tone="ink" />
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
  const entries = spec.layout?.home?.entries;
  const theme = activeTheme({ color: spec.app.color ?? null, themed: spec.app.themed ?? true });
  const card = useMemo(() => {
    const cards = previewOverview(spec, today, { memoKey });
    // Home's first card: a card, not the sentence above it, which a template's phone leaves out (`poc.html` homeCards).
    const onHome = cards
      .filter((c) => homeOrderOf(c.comp.config) !== null && isCard(c.comp))
      .sort((a, b) => homeOrderOf(a.comp.config)! - homeOrderOf(b.comp.config)!);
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
        style={styles.phone}
        accessible
        accessibilityRole="image"
        accessibilityLabel={`${spec.app.name} on Home`}
        pointerEvents="none"
        testID="template-phone"
      >
        <View style={styles.screen}>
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
              <Text style={styles.date} numberOfLines={1}>{`${date.weekday}, ${date.date}`}</Text>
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
                      <View key={i} style={[styles.dot, on ? styles.dotOn : null]} />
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
        </View>
        <View style={styles.island} />
      </View>
    </LookProvider>
  );
}

export const HomePreview = memo(HomePreviewImpl);

/** Where a card's template puts it on Home (`config.home.order`), else null. */
const homeOrderOf = (config: unknown): number | null => {
  const order = (config as { home?: { order?: unknown } } | null)?.home?.order;
  return typeof order === "number" ? order : null;
};

/** Whether a component draws a card: any type but a `blocks` tree with no `card` block in it (the pay month's sentence). */
function isCard(comp: { type: string; config: unknown }): boolean {
  if (comp.type !== "blocks") return true;
  const has = (node: unknown): boolean => {
    const n = node as { b?: unknown; kids?: unknown[] } | null;
    return !!n && (n.b === "card" || (Array.isArray(n.kids) && n.kids.some(has)));
  };
  return has((comp.config as { tree?: unknown } | null)?.tree);
}

const styles = StyleSheet.create({
  phone: {
    alignSelf: "center",
    width: PHONE.width,
    padding: PHONE.border,
    borderRadius: 30,
    backgroundColor: PREVIEW_FRAME,
  },
  screen: { height: PHONE.screen, borderRadius: 25, overflow: "hidden", backgroundColor: COLORS.bg },
  inner: { width: PHONE.inner, transform: [{ scale: SCALE }], transformOrigin: "left top" },
  island: {
    position: "absolute",
    top: 11,
    left: PHONE.width / 2 - 23,
    width: 46,
    height: 13,
    borderRadius: 7,
    backgroundColor: PREVIEW_FRAME,
  },
  sheet: { paddingTop: 36, paddingHorizontal: SPACE.md },
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingTop: HOME_HEAD.padY,
  },
  title: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10 },
  arrows: { flexDirection: "row", gap: SPACE.sm },
  arrow: {
    width: HOME_HEAD.arrow,
    height: HOME_HEAD.arrow,
    borderRadius: RADII.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.surface,
  },
  arrowOff: { opacity: 0.35 },
  date: { ...HOME_TEXT.date, color: COLORS.ink3, marginTop: HOME_HEAD.gap },
  card: { marginTop: HOME_HEAD.pageTop },
  foot: { flexDirection: "row", alignItems: "center", height: 44 },
  footSide: { flex: 1 },
  dots: { flexDirection: "row", gap: 15 },
  dot: { width: 7, height: 7, borderRadius: RADII.pill, backgroundColor: COLORS.lineStrong },
  dotOn: { backgroundColor: COLORS.ink },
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
