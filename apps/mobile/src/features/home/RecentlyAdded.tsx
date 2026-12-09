// Home's Recently added (the Templates board's rounds 46, 53 and 61: recentHome, recentRow, recentMore): one list across
// every app, newest added first. Its heading is words only ("Recently added", 22/28). It shows six rows, and six more
// each time the list's end comes into view (Home's page tells it, `endSeq`); two skeleton rows stand at the end while
// there are more, and the tables' next pages are read once the loaded rows run out. A next page that does not come is
// asked for once: "More did not load" with Try Again stands where the bones were.
//
// A row is two lines. Line 1: the title, and the value at the right in grey ("RM 9.50", "Due 20 Nov, 5 pm"; "Overdue" in
// the late red, Medium). Line 2, 4 under it and at least the badge's 24 tall: the app's badge (ui/AppBadge, as on
// Notifications' cards; board v110, round 83), then 8 on, Lucide's timer and how long ago it was added ("⏲ 10 minutes
// ago"). Rows are split by hairlines, none over the first (round 79). A tap opens the entry's preview: a
// template's table opens its row in its drawer over Home, in the app's own look, as the app's own Home page does; any
// other opens the entry's sheet.
//
// What an app lists comes from its own `layout.home` (./recent.ts recentSources), so a new template is listed with no
// change here. With no app that lists anything, the section draws nothing.
//
// Search (board v92, rounds 69, 70 and 75): the heading row ends in a 44 pt round search button, 12 over the list; a tap
// drops a search field down under the heading (200 ms, its height and fade; at once under Reduce Motion) with the
// keyboard in it. A quarter second after the typing stops, every table is searched on the server, newest added first
// (`order=added&q=`, ./recent.ts searchWords; an app whose name holds the words lists every row), and the list shows
// every match, reading the next pages as its end comes into view; else the empty state, "No matches for “…”", with
// Clear search, which empties the field and keeps the keyboard in it. Tapped again, the field folds up and is cleared;
// a capture landing on Home folds it too. With no rows at all the list says "Nothing added yet".
//
// A capture tossed into its poster (board v92, round 69) washes its new row as it leads the list (store/recent-wash.ts).
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Path } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";

import { mixHex } from "@storelah/shared/theme/chart";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { APP_TZ, zonedInstant } from "@storelah/shared/clock";
import { tableDataOf } from "@storelah/shared/templates/data-view";

import { isExampleId } from "@/features/onboarding/script";
import { TourSpot } from "@/features/onboarding/spots";
import { useExampleRows } from "@/features/onboarding/store";
import { EntryDrawer } from "@/features/record/RowDrawer";
import { appBundleQuery, useAppBundle, useApps } from "@/lib/api/queries/apps";
import { useHomeNow } from "@/lib/api/queries/home";
import { flattenRows, useCollectionRows } from "@/lib/api/queries/rows";
import { LINKS } from "@/lib/links";
import { useNow } from "@/lib/now";
import { useHomeStore } from "@/store/home";
import { useRecentWash, washAt } from "@/store/recent-wash";
import { AppBadge, APP_BADGE } from "@/ui/AppBadge";
import { Banner } from "@/ui/Banner";
import { EmptyState } from "@/ui/EmptyState";
import { Icon, iconStroke } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import {
  caretOf,
  FONTS,
  LookProvider,
  lookOf,
  ROW_WASH,
  useLook,
  useShelfInk,
  useTheme,
  type ShelfInk,
} from "@/ui/tokens";

import {
  NOTHING_YET,
  noMatchesFor,
  RECENT_PAGE,
  RECENTLY_ADDED,
  recentLabel,
  recentRows,
  recentSources,
  searchWords,
  type RecentRow,
} from "./recent";

type App = ResponseOf<"apps">["apps"][number];
const NO_APPS: App[] = [];

/** The most tables Recently added reads: one read each, a fixed number so the hooks keep their order. */
export const RECENT_TABLES = 8;
/**
 * A row (`.rr`): 12 above and below, a hairline over it but the first; line 2 4 under line 1, at least the badge's 24
 * tall, the badge 8 before the timer (round 83), the timer 14 at stroke 2, 4 before when (board v103 `.rr-when`). Its
 * skeleton: 14 above, 12 below.
 */
export const RECENT_ROW = { pad: 12, under: 4, gap: 8, line2: APP_BADGE.height, timer: 14, timerGap: 4 };
/** The search button (`.rr-sbtn`: 44 round, the profile button's size, round 75; a 20 pt glass at 1.25). */
export const RECENT_SEARCH = { button: 44, glyph: 20 };
/** The heading row (`.rr-hrow`): 44 high, 12 over what comes under it (round 76). */
export const RECENT_HEAD = { height: 44, below: 12 };
/** How long the typing rests before the tables are searched. */
export const RECENT_SEARCH_WAIT_MS = 250;
/** The field (`.rr-find`, `.bsearch.rr-q`): 44 tall, 12 corners, 4 under the heading and 12 over the first row. */
export const RECENT_FIELD = { height: 44, radius: 12, above: 4, below: 12 };
/** It drops down or folds up in this long (round 70: 200 ms in, 180 ms out). */
export const RECENT_FOLD_MS = { open: 200, close: 180 };

/**
 * Every app's newest rows in one list, newest added first: each table's newest added (one page at a time from the
 * server, `order: "added"`, under the table's own key so a save, a tick or an edit shows here at once), or with `query`
 * the rows of every table that match it, read the same way. `rows` is null
 * until every table is read; `listed` is whether any app lists anything; `more` whether a table has pages still unread,
 * which `loadMore` reads; `moreFailed` whether a table's next page did not come (it stays so until one does), and
 * `fetching` whether a next page is on its way.
 */
export function useRecentlyAdded(query = "") {
  const apps = useApps().data?.apps ?? NO_APPS;
  const sources = useMemo(() => apps.flatMap(recentSources).slice(0, RECENT_TABLES), [apps]);
  // While searching, each table is read with the words (none for an app whose name holds them: every row matches).
  const newest = (i: number) => ({
    enabled: !!sources[i],
    order: "added" as const,
    q: sources[i] ? searchWords(sources[i].app.name, query) : undefined,
  });
  const queries = [
    useCollectionRows(sources[0]?.table.id ?? "", newest(0)),
    useCollectionRows(sources[1]?.table.id ?? "", newest(1)),
    useCollectionRows(sources[2]?.table.id ?? "", newest(2)),
    useCollectionRows(sources[3]?.table.id ?? "", newest(3)),
    useCollectionRows(sources[4]?.table.id ?? "", newest(4)),
    useCollectionRows(sources[5]?.table.id ?? "", newest(5)),
    useCollectionRows(sources[6]?.table.id ?? "", newest(6)),
    useCollectionRows(sources[7]?.table.id ?? "", newest(7)),
  ];
  const reads = queries.slice(0, sources.length);
  // The server's day, at the clock's time: what "today" is read against.
  const clock = useNow();
  const today = useHomeNow({ enabled: apps.length > 0 }).data?.day ?? clock.slice(0, 10);
  const read = reads.every((r) => !!r.data);
  // Only a first read that failed has nothing to show: a refresh that fails keeps the list it had.
  const failed = reads.some((r) => r.isError && !r.data);
  const [d0, d1, d2, d3, d4, d5, d6, d7] = queries.map((q) => q.data);
  const [m0, m1, m2, m3, m4, m5, m6, m7] = queries.map((q, i) => i < sources.length && q.hasNextPage);
  const [r0, r1, r2, r3, r4, r5, r6, r7] = queries.map((q) => q.refetch);
  const [n0, n1, n2, n3, n4, n5, n6, n7] = queries.map((q) => q.fetchNextPage);
  const listed = sources.length;
  const retry = useCallback(
    () => [r0, r1, r2, r3, r4, r5, r6, r7].slice(0, listed).forEach((refetch) => void refetch()),
    [r0, r1, r2, r3, r4, r5, r6, r7, listed],
  );
  const mores = [m0, m1, m2, m3, m4, m5, m6, m7];
  const more = mores.some(Boolean);
  const fetching = queries.some((q) => q.isFetchingNextPage);
  const moreFailed = reads.some((r) => r.isFetchNextPageError);
  const loadMore = useCallback(() => {
    if (fetching) return;
    [n0, n1, n2, n3, n4, n5, n6, n7].forEach((next, i) => {
      if ([m0, m1, m2, m3, m4, m5, m6, m7][i]) void next();
    });
  }, [fetching, n0, n1, n2, n3, n4, n5, n6, n7, m0, m1, m2, m3, m4, m5, m6, m7]);
  const minute = clock.slice(11, 16);
  // The first-open tour's example rows (round 93): on the phone only, at the top of their app's table, never searched.
  const examples = useExampleRows();
  // Made again only when a table's rows, the day or the minute change.
  const rows = useMemo(() => {
    if (!read) return null;
    const now = Date.parse(zonedInstant(APP_TZ, `${today}T${minute}`) ?? "");
    const pages = [d0, d1, d2, d3, d4, d5, d6, d7];
    const unread = [m0, m1, m2, m3, m4, m5, m6, m7];
    const shown = (source: (typeof sources)[number]) =>
      query.trim()
        ? []
        : examples
            .filter((e) => e.template === source.app.templateSlug && e.table === source.table.key)
            .map((e) => e.row);
    return recentRows(
      sources.map((source, i) => ({ source, rows: [...shown(source), ...flattenRows(pages[i])], more: unread[i] })),
      today,
      now,
    );
  }, [read, sources, today, minute, query, examples, d0, d1, d2, d3, d4, d5, d6, d7, m0, m1, m2, m3, m4, m5, m6, m7]);
  return { rows, listed: listed > 0, failed, retry, more, loadMore, moreFailed, fetching };
}

/** One row: a hairline over it (none over the first), its title and value, then its app's badge and how long ago. */
export const RecentLine = memo(function RecentLine({
  row,
  ink,
  onOpen,
  first = false,
  testID,
}: {
  row: RecentRow;
  ink: ShelfInk;
  onOpen: (row: RecentRow) => void;
  /** The list's first row: no hairline over it (board v103). */
  first?: boolean;
  testID: string;
}) {
  return (
    <PressableScale
      onPress={() => onOpen(row)}
      feedback="opacity"
      accessibilityRole="button"
      accessibilityLabel={recentLabel(row)}
      accessibilityHint="Opens it"
      style={[styles.row, first ? styles.firstRow : { borderTopColor: ink.line }]}
      testID={testID}
    >
      <RowWash id={row.id} testID={`${testID}-wash`} />
      <View style={styles.first}>
        <Text variant="body" style={[styles.title, { color: ink.ink }]} numberOfLines={1}>
          {row.title}
        </Text>
        {row.right ? (
          <Text
            variant="meta"
            style={[styles.right, row.late ? [styles.late, { color: ink.lateInk }] : { color: ink.ink2 }]}
            numberOfLines={1}
            tabular
            testID={`${testID}-value`}
          >
            {row.right}
          </Text>
        ) : null}
      </View>
      <View style={styles.meta} testID={`${testID}-meta`}>
        {/* The badge gives way, never the time: a long app name at a large text size ends in an ellipsis. */}
        <AppBadge name={row.appName} templateSlug={row.templateSlug} shrink testID={`${testID}-badge`} />
        {row.ago ? (
          <View style={styles.when} testID={`${testID}-when`}>
            <TimerGlyph color={ink.ink3} />
            <Text variant="meta" style={{ color: ink.ink3 }} numberOfLines={1}>
              {row.ago}
            </Text>
          </View>
        ) : null}
      </View>
    </PressableScale>
  );
});

/**
 * The wash of a row that just landed (board `.spot`): the look's colour at 18% behind it, held, then faded; under Reduce
 * Motion it stays still a moment and goes. Played once, when the row shows within the wash's window.
 */
function RowWash({ id, testID }: { id: string; testID: string }) {
  const at = useRecentWash((s) => washAt(s.marked, id, Date.now()));
  const reduced = useReducedMotion();
  const look = useLook();
  const { ink } = useTheme();
  const shown = useSharedValue(1);
  // The landing whose wash has run: a later landing of the same row washes it again.
  const [played, setPlayed] = useState<number | null>(null);
  const on = at != null && at !== played;
  useEffect(() => {
    if (at == null) return;
    const done = () => {
      setPlayed(at);
      useRecentWash.getState().done(id);
    };
    shown.set(1);
    if (reduced) {
      const timer = setTimeout(done, ROW_WASH.reducedMs);
      return () => clearTimeout(timer);
    }
    shown.set(
      withDelay(
        ROW_WASH.ms * ROW_WASH.hold,
        withTiming(0, { duration: ROW_WASH.ms * (1 - ROW_WASH.hold), easing: Easing.out(Easing.quad) }, (finished) => {
          "worklet";
          if (finished) scheduleOnRN(done);
        }),
      ),
    );
  }, [at, id, reduced, shown]);
  const style = useAnimatedStyle(() => ({ opacity: shown.get() }));
  if (!on) return null;
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.wash, { backgroundColor: mixHex(look.accent, ink.bg, ROW_WASH.share) }, style]}
      testID={testID}
    />
  );
}

/** Lucide's timer (ISC), 14 pt at stroke 2 on its 24 grid, before when a row was added (board v103 `I.timer`). */
function TimerGlyph({ color }: { color: string }) {
  const size = RECENT_ROW.timer;
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      <Path d="M10 2h4M12 14l3-3" />
      <Circle cx={12} cy={14} r={8} />
    </Svg>
  );
}

/** Lucide's search, the board's 20 pt glass at 1.25, in `color`. */
function SearchGlyph({ color }: { color: string }) {
  const size = RECENT_SEARCH.glyph;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeLinecap="round">
      <Circle cx={11} cy={11} r={8} strokeWidth={(iconStroke(size) * 24) / size} />
      <Path d="m21 21-4.3-4.3" strokeWidth={(iconStroke(size) * 24) / size} />
    </Svg>
  );
}

/**
 * The search field under the heading (the Data pages' field at an inline row's 44: the soft grey, 12 corners, the
 * glass, 17/22 words, "Search", a clear button while it holds words). It drops down as it mounts and folds up when
 * `open` goes false, then calls `onFolded`.
 */
function RecentSearch({
  open,
  query,
  onQuery,
  onFolded,
  inputRef,
  ink,
}: {
  open: boolean;
  query: string;
  onQuery: (q: string) => void;
  onFolded: () => void;
  /** The field, so Clear search can keep the keyboard in it. */
  inputRef: RefObject<TextInput | null>;
  ink: ShelfInk;
}) {
  const reduced = useReducedMotion();
  const t = useTheme();
  const full = RECENT_FIELD.above + RECENT_FIELD.height + RECENT_FIELD.below;
  const shown = useSharedValue(reduced ? 1 : 0);
  const latest = useRef(onFolded);
  useEffect(() => {
    latest.current = onFolded;
  });
  useEffect(() => {
    const folded = () => latest.current();
    if (reduced) {
      shown.set(open ? 1 : 0);
      if (!open) folded();
      return;
    }
    shown.set(
      withTiming(
        open ? 1 : 0,
        {
          duration: open ? RECENT_FOLD_MS.open : RECENT_FOLD_MS.close,
          easing: open ? Easing.bezier(0.2, 0, 0, 1) : Easing.bezier(0.3, 0, 1, 1),
        },
        (finished) => {
          "worklet";
          if (finished && !open) scheduleOnRN(folded);
        },
      ),
    );
  }, [open, reduced, shown, full]);
  const style = useAnimatedStyle(() => ({ height: full * shown.get(), opacity: shown.get() }));
  return (
    <Animated.View style={[styles.find, style]} testID="home-recent-find">
      <View style={[styles.field, { backgroundColor: ink.surface }]}>
        <Icon name="search" size={18} tone="ink3" strokeWidth={1.7} />
        <TextInput
          ref={inputRef}
          value={query}
          onChangeText={onQuery}
          autoFocus
          placeholder="Search"
          placeholderTextColor={t.placeholder}
          keyboardAppearance={t.keyboard}
          {...caretOf(t)}
          accessibilityLabel="Search recently added"
          autoComplete="off"
          autoCorrect={false}
          returnKeyType="search"
          style={[styles.input, { color: ink.ink }]}
          testID="home-recent-search"
        />
        {query ? (
          <PressableScale
            onPress={() => onQuery("")}
            feedback="opacity"
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            style={[styles.clear, { backgroundColor: t.ink.lineStrong }]}
            testID="home-recent-search-clear"
          >
            {/* `.clr`: the strong hairline's grey with its × in the page's colour, in either scheme. */}
            <Icon name="close" size={12} color={t.ink.bg} strokeWidth={2} />
          </PressableScale>
        ) : null}
      </View>
    </Animated.View>
  );
}

/** Two rows' bones (`.rr-sk`): a title bar and a value bar, then a meta bar; no hairline over the list's first. */
function RecentBones({ ink, first = false, testID }: { ink: ShelfInk; first?: boolean; testID: string }) {
  return (
    <View testID={testID}>
      {[0, 1].map((i) => (
        <View key={i} style={[styles.bones, first && i === 0 ? styles.firstRow : { borderTopColor: ink.line }]}>
          <View style={styles.first}>
            <Skeleton width={150} height={16} radius={6} />
            <Skeleton width={56} height={14} radius={6} style={styles.boneRight} />
          </View>
          <Skeleton width={132} height={12} radius={6} />
        </View>
      ))}
    </View>
  );
}

export type RecentlyAddedProps = {
  /** Goes up each time Home's page is scrolled to its end: six more rows show. */
  endSeq?: number;
};

/** `value` once it has stayed the same `wait` ms; "" at once. */
function useSettled(value: string, wait: number): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), wait);
    return () => clearTimeout(t);
  }, [value, wait]);
  return value.trim() === "" ? "" : settled;
}

/** The section on Home, under the shelf's dots. */
export function RecentlyAdded({ endSeq = 0 }: RecentlyAddedProps) {
  const router = useRouter();
  const ink = useShelfInk();
  // The search: `open` while the field is down (or dropping), `mounted` while it is drawn (folding up included).
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchMounted, setSearchMounted] = useState(false);
  const [query, setQuery] = useState("");
  const input = useRef<TextInput>(null);
  const searched = useSettled(query, RECENT_SEARCH_WAIT_MS).trim();
  const searching = searched !== "";
  const { rows, listed, failed, retry, more, loadMore, moreFailed, fetching } = useRecentlyAdded(searched);
  const apps = useApps().data?.apps ?? NO_APPS;
  const [shown, setShown] = useState(RECENT_PAGE);
  // The end came into view: six more, and the tables' next pages once the loaded rows run out. A search shows every
  // match it has, and reads its next pages each time.
  const seen = useRef(endSeq);
  const [searchEnd, setSearchEnd] = useState(0);
  useEffect(() => {
    if (endSeq === seen.current) return;
    seen.current = endSeq;
    setShown((n) => n + RECENT_PAGE);
    setSearchEnd((n) => n + 1);
  }, [endSeq]);
  const loaded = rows?.length ?? 0;
  const visible = searching ? loaded : shown;
  // Not after a next page failed: each try that ended makes `loadMore` anew, so this would ask again and again (every
  // few seconds offline, back to back on a refusal). Try Again asks once more.
  useEffect(() => {
    if (!searching && rows && more && shown >= loaded && !moreFailed) loadMore();
  }, [searching, rows, more, shown, loaded, loadMore, moreFailed]);
  const asked = useRef(0);
  useEffect(() => {
    if (!searching || searchEnd === asked.current) return;
    asked.current = searchEnd;
    if (rows && more && !moreFailed) loadMore();
  }, [searching, searchEnd, rows, more, moreFailed, loadMore]);
  // The next page did not come and every loaded row shows: Try Again where the bones stood, bones again while it asks.
  const moreStuck = moreFailed && !fetching && !!rows && visible >= rows.length;
  // The row whose preview is open in its table's drawer, which draws from its app's bundle.
  const [preview, setPreview] = useState<RecentRow | null>(null);
  const bundle = useAppBundle(preview?.appSlug ?? "");
  const client = useQueryClient();
  // The row last tapped, while its app's bundle is read: a later tap takes over from it.
  const tapped = useRef<RecentRow | null>(null);
  const openSheet = useCallback(
    (row: RecentRow) => router.push(LINKS.record(row.appSlug, row.table, row.id)),
    [router],
  );
  const open = useCallback(
    (row: RecentRow) => {
      const app = apps.find((a) => a.slug === row.appSlug);
      tapped.current = app && tableDataOf(app.config)[row.table] ? row : null;
      if (!tapped.current) return openSheet(row);
      // The preview opens once the app's bundle is here (the phone's own, else read now). The app not loading opens the
      // entry's own sheet instead, which reads the entry alone, and no preview is left to come up when the app does.
      void client.ensureQueryData(appBundleQuery(row.appSlug)).then(
        () => {
          if (tapped.current === row) setPreview(row);
        },
        () => {
          if (tapped.current !== row) return;
          tapped.current = null;
          openSheet(row);
        },
      );
    },
    [apps, client, openSheet],
  );
  const toggleSearch = () => {
    if (searchOpen) {
      setSearchOpen(false);
      setQuery("");
      return;
    }
    setSearchMounted(true);
    setSearchOpen(true);
  };
  // Clear search (the no-match state's pill): the field empties and keeps the keyboard.
  const clearSearch = () => {
    setQuery("");
    input.current?.focus();
  };
  // A capture landing on Home folds it at once (board: the landing closes the search).
  const glide = useHomeStore((s) => s.glide?.seq ?? 0);
  const glided = useRef(glide);
  useEffect(() => {
    if (glide === glided.current) return;
    glided.current = glide;
    setSearchOpen(false);
    setSearchMounted(false);
    setQuery("");
  }, [glide]);
  // No app lists anything (none yet, or none that names what it lists): the section draws nothing.
  if (!listed) return <View style={styles.section} testID="home-recent" />;
  // Anything to search; the field, once down, stays whatever its words find.
  const searchable = (!searching && !!rows?.length) || searchMounted;
  const list = rows?.slice(0, visible) ?? [];
  return (
    <View style={styles.section} testID="home-recent">
      <View style={styles.head} testID="home-recent-head">
        <Text
          variant="sectionHeading"
          style={[styles.heading, { color: ink.ink }]}
          numberOfLines={1}
          testID="home-recent-heading"
        >
          {RECENTLY_ADDED}
        </Text>
        {searchable ? (
          <PressableScale
            onPress={toggleSearch}
            accessibilityRole="button"
            accessibilityLabel="Search recently added"
            accessibilityState={{ expanded: searchOpen }}
            fill={searchOpen ? { rest: ink.ink, pressed: ink.ink2 } : { rest: ink.surface, pressed: ink.surface2 }}
            style={styles.searchButton}
            testID="home-recent-search-button"
          >
            <SearchGlyph color={searchOpen ? ink.page : ink.ink} />
          </PressableScale>
        ) : null}
      </View>
      {searchable && searchMounted ? (
        <RecentSearch
          open={searchOpen}
          query={query}
          onQuery={setQuery}
          onFolded={() => setSearchMounted(false)}
          inputRef={input}
          ink={ink}
        />
      ) : null}
      {failed ? (
        <Banner
          tone="bad"
          title="These did not load"
          message="Check your connection, then try again."
          action={{ label: "Try Again", onPress: retry }}
          testID="home-recent-error"
        />
      ) : !rows ? (
        <RecentBones ink={ink} first testID="home-recent-loading" />
      ) : rows.length ? (
        <>
          {list.map((row, i) => {
            const line = (
              <RecentLine
                key={row.id}
                row={row}
                ink={ink}
                onOpen={open}
                first={i === 0}
                testID={`home-recent-${row.id}`}
              />
            );
            // The first-open tour's example row is a spot it points at (round 93).
            return isExampleId(row.id) ? (
              <TourSpot key={row.id} name={`row:${row.id}`}>
                {line}
              </TourSpot>
            ) : (
              line
            );
          })}
          {moreStuck ? (
            <Banner
              tone="bad"
              title="More did not load"
              message="Check your connection, then try again."
              action={{ label: "Try Again", onPress: loadMore }}
              testID="home-recent-more-error"
            />
          ) : visible < rows.length || more ? (
            <RecentBones ink={ink} testID="home-recent-more" />
          ) : null}
        </>
      ) : searching ? (
        <EmptyState
          title={noMatchesFor(searched)}
          action={{ label: "Clear search", onPress: clearSearch }}
          testID="home-recent-no-results"
        />
      ) : (
        <EmptyState title={NOTHING_YET} testID="home-recent-none" />
      )}
      {preview && bundle.data ? (
        <LookProvider look={lookOf(bundle.data.app.templateSlug)}>
          <EntryDrawer
            bundle={bundle.data}
            table={preview.table}
            target={{ kind: "row", id: preview.id }}
            onClose={() => setPreview(null)}
          />
        </LookProvider>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // `.shf-rc`: 6 under the dots, the page's 20 gutter (the page's own foot clears the dock).
  section: { paddingTop: 6, paddingHorizontal: 20 },
  // `.rr-hrow` (rounds 70 and 76): the heading, then the search button on the right, 44 high, 12 over the list.
  head: {
    minHeight: RECENT_HEAD.height,
    paddingBottom: RECENT_HEAD.below,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  heading: { flexShrink: 1 },
  // `.rr-sbtn`: 44 round on the soft grey (ink while the field is down).
  searchButton: {
    width: RECENT_SEARCH.button,
    height: RECENT_SEARCH.button,
    borderRadius: RECENT_SEARCH.button / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  // `.rr-find`: clips while it moves; 4 under the heading row's 12, 12 over the first row.
  find: { overflow: "hidden", paddingTop: RECENT_FIELD.above },
  field: {
    height: RECENT_FIELD.height,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 14,
    paddingRight: 10,
    borderRadius: RECENT_FIELD.radius,
    borderCurve: "continuous",
  },
  input: { flex: 1, minWidth: 0, paddingVertical: 0, fontFamily: FONTS.regular, fontSize: 17, lineHeight: 22 },
  clear: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  // `.rr`: 12 above and below, a hairline over it.
  row: { paddingVertical: RECENT_ROW.pad, borderTopWidth: 1 },
  // `#recent-home > .rr:first-child` (board v103): no line over the list's first row.
  firstRow: { borderTopWidth: 0 },
  // `.spot::after`: behind the row's words, the row's own box.
  wash: { ...StyleSheet.absoluteFill },
  // `.rr-1`: the title, then the value at the right, 8 apart.
  first: { flexDirection: "row", alignItems: "center", gap: RECENT_ROW.gap, minWidth: 0 },
  title: { flex: 1, minWidth: 0 },
  right: { flexShrink: 0 },
  // `.rr-v.late`: Medium, in the late red.
  late: { fontFamily: FONTS.medium },
  // `.rr-2` (round 83): 4 under line 1, at least 24 tall: the app's badge, 8, then `.rr-when`, the timer 4 before when,
  // level on the badge's middle.
  meta: {
    marginTop: RECENT_ROW.under,
    minHeight: RECENT_ROW.line2,
    flexDirection: "row",
    alignItems: "center",
    gap: RECENT_ROW.gap,
    minWidth: 0,
  },
  when: { flexDirection: "row", alignItems: "center", gap: RECENT_ROW.timerGap, flexShrink: 0 },
  // `.rr-sk`: 14 above, 12 below, 8 between its lines.
  bones: { gap: 8, paddingTop: 14, paddingBottom: 12, borderTopWidth: 1 },
  boneRight: { marginLeft: "auto" },
});
