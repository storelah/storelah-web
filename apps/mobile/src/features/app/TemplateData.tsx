// Data on an app whose template gives its tables a `data` config (README "Expenses → Data", `poc.html` myData, dataBar),
// built beside DataTables: every table on underline tabs, a lock on the ones only the engine writes, one table at a time,
// and a bottom bar in place of the floating one, with a seamless search and a round "+", or a round pencil on a locked
// table. Both open the app's Settings, the hub where everything is added and changed (settings-hub.ts). A locked table is read whole and matched here, so "Ongoing" finds rows; the others search every row
// on the server. All of it is fed by `collections[].data`.
//
// Board v103: the search field has 12 corners (round 54), the "+" and the pencil are a 52 pt rounded square (16
// corners, a 24 pt mark at 1.5). A table with no rows is the one empty state in its role's words (./data-empty.ts), with
// nothing to add from it (round 88), in the middle of the room between the table's head and the bar (round 87); a search
// that finds nothing says so with Clear search. While rows are read, three skeleton rows, never a spinner.
//
// Round 93 (AUDIT #4, one meaning per gesture): a to-do's row swipes left to Done, as on Notifications, with the undo
// ring; any other typed row swipes left to Delete. A done to-do doesn't swipe.
import { BlurView } from "expo-blur";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { RefreshControl, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import Animated, { useAnimatedScrollHandler, type SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path, Rect } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";

import { isYes } from "@storelah/shared/records/filters";
import {
  columnWidths,
  listsOf,
  matchTableRows,
  tableDataOf,
  tableModel,
  type TableField,
  type TableRowModel,
} from "@storelah/shared/templates/data-view";
import type { TableData } from "@storelah/shared/templates/spec";

import { useTickDue } from "@/features/home/up-next";
import { useTakeExpanded } from "@/features/record/expand";
import { RowDrawer, useRemoveRow, type DrawerTarget } from "@/features/record/RowDrawer";
import type { AppBundle } from "@/lib/api/queries/apps";
import { useMoneyFacts } from "@/lib/api/queries/money";
import { flattenRows, useCollectionRows } from "@/lib/api/queries/rows";
import { measureCell, TemplateGrid, type GridSwipe } from "@/renderer/blocks/TemplateGrid";
import type { Collection } from "@/renderer/views";
import { Banner } from "@/ui/Banner";
import { EmptyState } from "@/ui/EmptyState";
import { Icon } from "@/ui/Icon";
import { useNoPageSwipe } from "@/ui/page-swipe";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { caretOf, COLORS, DATA_ADD_SHADOW, FONTS, useTheme, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import { useDataBarHeight } from "./data-bar";
import { dataEmpty, noMatchesFor } from "./data-empty";

const SEARCH_WAIT_MS = 250;
/** The "+" and the pencil (board v103 `.addfab`, round 54): a 52 pt rounded square, 16 corners, a 24 pt mark at 1.5. */
export const DATA_ADD = { size: 52, radius: 16, glyph: 24, stroke: 1.5 };
/** The search field (`.bsearch`, round 54's "one shape, squarer"): 48 high, 12 corners. */
export const DATA_SEARCH = { height: 48, radius: 12 };
/** How near the end a table reads its next page. */
const NEAR_END = 400;

/** Whether an app's tables draw here, not on today's grid. */
export const hasTemplateData = (config: unknown) => Object.keys(tableDataOf(config)).length > 0;

function useSettled(value: string, wait: number): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), wait);
    return () => clearTimeout(t);
  }, [value, wait]);
  return value === "" ? "" : settled;
}

/** A locked table's mark (`poc.html` I.lock). */
function Lock() {
  const { ink3 } = useTheme().ink;
  return (
    <Svg width={12} height={12} viewBox="0 0 16 16">
      <Rect x={3} y={7} width={10} height={7.5} rx={2} fill={ink3} />
      <Path d="M5.2 7V5.2a2.8 2.8 0 0 1 5.6 0V7" fill="none" stroke={ink3} strokeWidth={1.6} />
    </Svg>
  );
}

function Tabs({
  tables,
  shown,
  counted,
  onPick,
}: {
  tables: readonly Collection[];
  shown: string;
  /** The tables that say how many rows they hold: an app's lists (`poc.html` tdDataView `.tcount`). */
  counted: readonly string[];
  onPick: (key: string) => void;
}) {
  // On a page that swipes to the next app, a drag along the tabs scrolls them, never the page.
  const noPageSwipe = useNoPageSwipe();
  const themed = useThemedStyles(makeThemed);
  const row = (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      accessibilityLabel="Table"
      contentContainerStyle={styles.tabRow}
    >
      {tables.map((t) => {
        const on = t.key === shown;
        const locked = t.writePolicy === "locked";
        const count = counted.includes(t.key) ? t.recordCount : undefined;
        return (
          <PressableScale
            key={t.key}
            onPress={() => onPick(t.key)}
            feedback="opacity"
            accessibilityRole="tab"
            accessibilityLabel={[t.label, locked ? "locked" : "", count != null ? String(count) : ""]
              .filter(Boolean)
              .join(", ")}
            accessibilityState={{ selected: on }}
            style={styles.tab}
            testID={`data-tab-${t.key}`}
          >
            {locked ? <Lock /> : null}
            <Text style={[styles.tabWords, on ? themed.ink : themed.secondary]} numberOfLines={1}>
              {t.label}
            </Text>
            {count != null ? (
              <Text style={[styles.tabCount, themed.ink3]} tabular>
                {count}
              </Text>
            ) : null}
            {on ? <View style={[styles.underline, themed.inkFill]} /> : null}
          </PressableScale>
        );
      })}
    </ScrollView>
  );
  return (
    <View style={[styles.tabs, themed.tabs]}>
      {noPageSwipe ? <GestureDetector gesture={noPageSwipe}>{row}</GestureDetector> : row}
    </View>
  );
}

/** The bar under a table. */
function DataBar({
  col,
  query,
  onQuery,
  count,
  action,
}: {
  col: Collection;
  query: string;
  onQuery: (q: string) => void;
  count: string | null;
  action: ReactNode;
}) {
  const { bottom } = useSafeAreaInsets();
  const theme = useTheme();
  const themed = useThemedStyles(makeThemed);
  const foot = Math.max(bottom, 34);
  return (
    <KeyboardStickyView offset={{ closed: 0, opened: foot - 26 }} style={styles.barWrap}>
      <View style={[styles.bar, themed.bar, { paddingBottom: foot }]} testID="data-bar">
        <BlurView intensity={40} tint={theme.dark ? "dark" : "light"} style={StyleSheet.absoluteFill} />
        <View style={styles.searchWrap}>
          <View style={[styles.search, themed.surface]} testID="data-search-field">
            <Icon name="search" size={18} tone="ink3" strokeWidth={1.7} />
            <TextInput
              value={query}
              onChangeText={onQuery}
              placeholder={col.writePolicy === "locked" ? "Search" : `Search ${col.label}`}
              placeholderTextColor={theme.placeholder}
              keyboardAppearance={theme.keyboard}
              {...caretOf(theme)}
              accessibilityLabel={`Search ${col.label}`}
              autoComplete="off"
              autoCorrect={false}
              returnKeyType="search"
              style={[styles.searchInput, themed.ink]}
              testID="data-search"
            />
            {query ? (
              <PressableScale
                onPress={() => onQuery("")}
                feedback="opacity"
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                style={[styles.clear, themed.clear]}
                testID="data-search-clear"
              >
                <Icon name="close" size={12} tone="onStrong" strokeWidth={2} />
              </PressableScale>
            ) : null}
          </View>
          {count ? (
            <Text style={[styles.count, themed.secondary]} accessibilityLiveRegion="polite" testID="data-count">
              {count}
            </Text>
          ) : null}
        </View>
        {action}
      </View>
    </KeyboardStickyView>
  );
}

/** The widest a list's What column grows (`poc.html` tdDataView). */
const LIST_WHAT_MAX = 200;

/** One table: its rows, its search and its bar. */
function Table({
  bundle,
  col,
  data,
  head,
  tabs,
  topInset,
  scrollY,
  canEdit,
  refreshing,
  onRefresh,
  add,
  onAdded,
  onSettings,
  landed,
}: {
  bundle: AppBundle;
  col: Collection;
  data: TableData;
  head: ReactNode;
  tabs: ReactNode;
  topInset: number;
  scrollY: SharedValue<number>;
  canEdit: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  add: boolean;
  onAdded: () => void;
  onSettings?: (table: string) => void;
  landed: boolean;
}) {
  const slug = bundle.app.slug;
  const locked = col.writePolicy === "locked";
  const [query, setQuery] = useState("");
  const asked = useSettled(query.trim(), SEARCH_WAIT_MS);
  const searching = !locked && asked !== "";
  const base = useCollectionRows(col.id);
  const found = useCollectionRows(col.id, { q: asked, enabled: searching });
  const hasEngine = !!(bundle.app.config as { engine?: unknown } | null | undefined)?.engine;
  const facts = useMoneyFacts(slug, { enabled: hasEngine }).data ?? null;
  const fields = col.fields as unknown as readonly TableField[];
  const { remove } = useRemoveRow(col);
  const [drawer, setDrawer] = useState<DrawerTarget | null>(add ? { kind: "add" } : null);
  // A link's `add` opens the drawer, also when she was already here.
  const [addSeen, setAddSeen] = useState(add);
  if (add !== addSeen) {
    setAddSeen(add);
    if (add) setDrawer({ kind: "add" });
  }
  // A preview's Expand elsewhere opened this table for its row: the row's form, once the page has landed (round 93).
  const openExpanded = useCallback((id: string) => setDrawer({ kind: "row", id, edit: true }), []);
  useTakeExpanded(slug, col.key, openExpanded, landed);

  // A locked table is read whole, so search can match its computed columns here.
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = base;
  useEffect(() => {
    if (locked && hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [locked, hasNextPage, isFetchingNextPage, fetchNextPage]);

  const all = useMemo(() => tableModel(fields, data, flattenRows(base.data), facts), [fields, data, base.data, facts]);
  const hits = useMemo(
    () => (searching ? tableModel(fields, data, flattenRows(found.data), facts).rows : null),
    [searching, fields, data, found.data, facts],
  );
  const shown = useMemo(
    () => (locked ? matchTableRows(all.rows, query) : (hits ?? all.rows)),
    [locked, all.rows, hits, query],
  );
  // To-do's What is at most 200 wide (`poc.html` tdDataView); every other table's first column 220.
  const firstMax = listsOf(bundle.app.config).length > 0 ? LIST_WHAT_MAX : undefined;
  const widths = useMemo(
    () => columnWidths(all.columns, [...all.rows, ...(hits ?? [])], measureCell, firstMax),
    [all.columns, all.rows, hits, firstMax],
  );
  const reader = searching ? found : base;
  const n = locked ? shown.length : (found.data?.pages[0]?.matched ?? shown.length);
  const typed = query.trim() !== "";
  const count = typed ? `${n} ${n === 1 ? "result" : "results"}` : null;

  const loadMore = useCallback(() => {
    if (reader.hasNextPage && !reader.isFetchingNextPage && !reader.isFetchNextPageError) void reader.fetchNextPage();
  }, [reader]);
  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.set(e.contentOffset.y);
    if (e.contentOffset.y + e.layoutMeasurement.height > e.contentSize.height - NEAR_END) scheduleOnRN(loadMore);
  });
  const press = useCallback((row: TableRowModel) => setDrawer({ kind: "row", id: row.id }), []);
  const barHeight = useDataBarHeight();
  const hasForm = !!data.add;
  // A to-do (its preview ticks it: `data.view.tick`) swipes to Done unless it is done; any other typed row to Delete.
  const tick = data.view?.tick;
  const tickDue = useTickDue();
  const done = useMemo(() => {
    if (!tick) return null;
    const rows = [...flattenRows(base.data), ...flattenRows(found.data)];
    return new Set(rows.filter((r) => isYes(r.data[tick])).map((r) => r.id));
  }, [tick, base.data, found.data]);
  const swipe = useMemo<GridSwipe | null>(() => {
    if (!canEdit || locked) return null;
    if (tick && done) {
      return {
        word: "Done",
        can: (r) => !r.app && !done.has(r.id),
        onPress: (r) => void tickDue({ recordId: r.id, collectionId: col.id, field: tick }),
      };
    }
    return hasForm ? { word: "Delete", can: (r) => !r.app, onPress: (r) => void remove(r.id) } : null;
  }, [canEdit, locked, tick, done, tickDue, col.id, hasForm, remove]);
  const failed = !!base.error && !base.data;
  // The empty state alone under the table's head: the list grows to the bar, and it stands in the middle of that room.
  const alone = !failed && !reader.isPending && shown.length === 0;
  const empty = (
    <EmptyState
      title={typed ? noMatchesFor(query) : dataEmpty(col)}
      action={typed ? { label: "Clear search", onPress: () => setQuery("") } : undefined}
      place="alone"
      testID={`table-${col.key}-empty`}
    />
  );

  return (
    <>
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        // Starts at the band's foot (`topInset`), not padded under it, so the pull's spinner shows there (as Home's under
        // the status bar's strip, a9ccdcc2: iOS didn't move it by progressViewOffset); it draws past its top so the
        // band's glass still has the rows under it as they scroll.
        style={topInset ? { marginTop: topInset, overflow: "visible" } : undefined}
        contentInsetAdjustmentBehavior={topInset ? "never" : "automatic"}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        scrollIndicatorInsets={{ bottom: barHeight }}
        contentContainerStyle={[{ paddingBottom: alone ? barHeight : barHeight + 16 }, alone ? styles.grow : null]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            // No tint (round 93): the system's spinner keeps its haptic (RN #43388), one look everywhere.
          />
        }
        testID="app-scroll"
      >
        <View style={styles.page}>
          {head}
          {tabs}
        </View>
        {failed ? (
          <View style={styles.page}>
            <Banner
              tone="bad"
              testID={`table-${col.key}-failed`}
              title={`${col.label} did not load`}
              message="Check your connection, then try again."
              action={{ label: "Try Again", onPress: () => void base.refetch() }}
            />
          </View>
        ) : (
          <TemplateGrid
            columns={all.columns}
            rows={shown}
            widths={widths}
            scrollY={scrollY}
            swipe={swipe}
            loading={reader.isPending}
            more={reader.isFetchingNextPage}
            empty={empty}
            onRowPress={press}
            testID={`table-${col.key}`}
          />
        )}
        {reader.isFetchNextPageError ? (
          <PressableScale
            onPress={() => void reader.fetchNextPage()}
            feedback="opacity"
            accessibilityRole="button"
            accessibilityLabel="More entries did not load. Try again."
            style={styles.more}
            testID={`table-${col.key}-error`}
          >
            <Text tone="bad">More entries did not load. Try again.</Text>
          </PressableScale>
        ) : null}
      </Animated.ScrollView>
      <DataBar
        col={col}
        query={query}
        onQuery={setQuery}
        count={count}
        action={
          !canEdit || !onSettings ? null : locked || hasForm ? (
            // `poc.html` dataBar: the same round button, a pencil on a locked table, both to Settings.
            <PressableScale
              onPress={() => onSettings(col.key)}
              accessibilityRole="button"
              accessibilityLabel={locked ? "Change in Settings" : "Add in Settings"}
              style={styles.add}
              testID={locked ? "data-change" : "data-add"}
            >
              <Icon
                name={locked ? "edit" : "add"}
                size={DATA_ADD.glyph}
                tone="onStrong"
                strokeWidth={DATA_ADD.stroke}
              />
            </PressableScale>
          ) : null
        }
      />
      {drawer ? (
        <RowDrawer
          bundle={bundle}
          col={col}
          target={drawer}
          canEdit={canEdit}
          onClose={() => {
            setDrawer(null);
            if (add) onAdded();
          }}
          onSettings={onSettings ? () => onSettings(col.key) : undefined}
        />
      ) : null}
    </>
  );
}

/** Data: `table` is the one a link opens on, `add` opens its add drawer once. */
export function TemplateData({
  bundle,
  table,
  add = false,
  onAdded,
  head,
  topInset,
  scrollY,
  canEdit,
  refreshing,
  onRefresh,
  onSettings,
  landed = true,
}: {
  bundle: AppBundle;
  table?: string;
  add?: boolean;
  onAdded: () => void;
  /** Data's "+" or pencil, on the table of this key: the app's Settings. */
  onSettings?: (table: string) => void;
  /** What heads the page, over the tabs. */
  head: ReactNode;
  topInset: number;
  scrollY: SharedValue<number>;
  canEdit: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  /** The page has landed (its push ended): an Expand's row form may open (features/record/expand.ts). */
  landed?: boolean;
}) {
  const data = tableDataOf(bundle.app.config);
  const tables = useMemo(() => bundle.collections.filter((c) => data[c.key]), [bundle.collections, data]);
  const lists = useMemo(() => listsOf(bundle.app.config), [bundle.app.config]);
  const [picked, setPicked] = useState(table);
  // A link's `table` picks it, also when she was already here.
  const [tableSeen, setTableSeen] = useState(table);
  if (table !== tableSeen) {
    setTableSeen(table);
    if (table) setPicked(table);
  }
  const shown = tables.find((c) => c.key === picked) ?? tables[0];
  if (!shown) return null;
  return (
    <Table
      // A table's search and place stay with it: a tab starts clear, as the prototype's does.
      key={shown.id}
      bundle={bundle}
      col={shown}
      data={data[shown.key]}
      head={head}
      tabs={<Tabs tables={tables} shown={shown.key} counted={lists} onPick={setPicked} />}
      topInset={topInset}
      scrollY={scrollY}
      canEdit={canEdit}
      refreshing={refreshing}
      onRefresh={onRefresh}
      add={add}
      onAdded={onAdded}
      onSettings={onSettings}
      landed={landed}
    />
  );
}

const styles = StyleSheet.create({
  grow: { flexGrow: 1 },
  page: { paddingHorizontal: 16, gap: 16 },
  tabs: { marginHorizontal: -16, marginBottom: 8, borderBottomWidth: 1 },
  tabRow: { gap: 16, paddingHorizontal: 16 },
  tab: { height: 48, flexDirection: "row", alignItems: "center", gap: 5 },
  tabWords: { fontFamily: FONTS.medium, fontSize: 16, lineHeight: 22 },
  tabCount: { marginLeft: 6, fontFamily: FONTS.medium, fontSize: 13, lineHeight: 22 },
  underline: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: -1,
    height: 2,
    borderRadius: 1,
  },
  more: { padding: 16, alignItems: "center" },
  barWrap: { position: "absolute", left: 0, right: 0, bottom: 0 },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingTop: 12,
    paddingHorizontal: 16,
    overflow: "hidden",
    borderTopWidth: 1,
  },
  searchWrap: { flex: 1, minWidth: 0 },
  search: {
    height: DATA_SEARCH.height,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingLeft: 16,
    paddingRight: 12,
    borderRadius: DATA_SEARCH.radius,
    borderCurve: "continuous",
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 0,
    fontFamily: FONTS.regular,
    fontSize: 18,
  },
  clear: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  count: {
    position: "absolute",
    left: 16,
    top: 52,
    fontFamily: FONTS.regular,
    fontSize: 14,
    lineHeight: 18,
  },
  // `.addfab`: the brand blue on a soft blue shadow.
  add: {
    width: DATA_ADD.size,
    height: DATA_ADD.size,
    borderRadius: DATA_ADD.radius,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.brand,
    boxShadow: DATA_ADD_SHADOW,
  },
});

// Colour only, one set per scheme (useThemedStyles): the tabs' hairline, words and underline, the bar's glass and
// hairline, the search field's grey, its words and clear button, and the count's secondary words.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    tabs: { borderBottomColor: t.ink.line },
    ink: { color: t.ink.ink },
    ink3: { color: t.ink.ink3 },
    secondary: { color: t.secondaryText },
    inkFill: { backgroundColor: t.ink.ink },
    bar: { backgroundColor: t.barGlass, borderTopColor: t.ink.line },
    surface: { backgroundColor: t.ink.surface },
    clear: { backgroundColor: t.ink.lineStrong },
  });
