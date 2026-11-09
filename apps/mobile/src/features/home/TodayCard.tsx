// Home's Entries half, the receipt (`poc.html` .paper): the page's one list. The app half (HomeScreen hands it over as
// `header`) scrolls with it, then blue paper with a torn top, "Entries" and the table's count ("45 ›") going to Data,
// then every row, a page at a time as the list's end nears. A row opens its entry; the capture rows of what is being
// saved right now sit on top.
//
// What it lists: To-do's lists (`layout.home.recent`) under "Recently added", each list's newest 50 by when they were
// added, in one list newest first, each opening its drawer (recentList, RecentRow). An app with `layout.home.entries`
// that table's rows, newest first (entriesList). Any other app keeps
// its own rows: its band widget's (bandSource), its to-do table's Upcoming card's, or today's entries then the table's
// newest. An old app's to-do keeps its check (records/mark-done.ts: never a hard-coded "done"): a tap draws a ring round
// the check like a short timer (TaskRow), a second tap takes it back, and when the ring closes the entry's status is
// written and the row fades and slides out. A save the server refuses puts the row back and says so in the quiet toast.
//
// The capture rows are the dock's cards (features/capture/queue.ts), drawn inline instead of floating over the page, in
// the floating card's own words (homeStage): a ring, what was heard and the step the server is on, a tick once saved,
// then gone, leaving the entry in the list. Their look, haptics and VoiceOver announcements are the floating cards' own
// (ENDING_LOOK, useCardOutcome); one that ended without a save stays FAILED_STAY_MS and can be dismissed.
import { FlashList, type FlashListRef, type ListRenderItemInfo } from "@shopify/flash-list";
import { useRouter } from "expo-router";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  LayoutAnimation,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Path } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";

import type { CaptureCard } from "@storelah/shared/capture/queue-core";
import { APP_TZ, zonedInstant } from "@storelah/shared/clock";
import { NOTIFICATION_STATUS } from "@storelah/shared/logs/notification";
import type { ComponentDataByType, UpcomingRow } from "@storelah/shared/records/component-data";
import {
  doneAtNow,
  donePatch,
  flagItem,
  markDoneLabel,
  markedDoneText,
  markingLabel,
  type DoneRule,
} from "@storelah/shared/records/mark-done";
import { openBeyond, openLeft } from "@storelah/shared/widgets/derive";

import {
  cardAppSlug,
  cardEnding,
  cardLabel,
  cardTitle,
  dismissCard,
  ENDING_LOOK,
  useCardOutcome,
} from "@/features/capture/JobCardStack";
import type { AppBundle } from "@/lib/api/queries/apps";
import { useOverviewData } from "@/lib/api/queries/data";
import { useUpdateRecord } from "@/lib/api/queries/records";
import { flattenRows, useCollectionRows, useUpcomingPages } from "@/lib/api/queries/rows";
import { useCollectionSummary, type CollectionSummary } from "@/lib/api/queries/summary";
import { LINKS } from "@/lib/links";
import { useNow } from "@/lib/now";
import { FreshRemoveButton, useRemoveFresh } from "@/renderer/FreshRemove";
import { EntryRow, type RowTone } from "@/renderer/blocks/EntryRow";
import { TaskRow } from "@/renderer/blocks/TaskRow";
import { FILED_REST_MS } from "@/store/dock";
import { tableDataOf } from "@storelah/shared/templates/data-view";

import { FlowToast } from "@/features/numbers/FlowToast";
import { RowDrawer } from "@/features/record/RowDrawer";
import { useSession } from "@/lib/auth/session";
import { useFreshRow } from "@/store/fresh";
import { useRowTinted } from "@/store/tinted";
import { mergePending, useRoutedEntries } from "@/store/pending";
import { label as platformLabel } from "@/ui/copy";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/Icon";
import { EASE_OUT, FADE_IN, FADE_OUT, KEEP_UNDER_REDUCE_MOTION } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { QuietToast, TOAST_MS } from "@/ui/Toast";
import { COLORS, HOME_TEXT, PaperInkProvider, RADII, SPACE, useInk, useLook, WIDGET } from "@/ui/tokens";

import { useBinHandOff } from "./BinFlight";
import { RecentRow } from "./RecentRow";
import {
  aboveOf,
  bandSource,
  entriesList,
  homeEntries,
  homeRecent,
  homeStage,
  onlyHeld,
  todayList,
  todoCard,
  todoList,
  todoRule,
  pagedTodoList,
  widgetHeld,
  widgetList,
  recentList,
  type Leaving,
  type RecentItem,
  type TodayItem,
  type TodayList,
} from "./today";

/** Every row's height (`poc.html` .erow). */
const ROW_HEIGHT = WIDGET.row.paper;
/** The longest a filed row waits for the list to show its entry. */
const LIST_WAIT_MS = 4_000;
/** Room under the last row, clear of the floating bar (`poc.html` .paper's padding). */
const PAPER_FOOT = 130;
/** The torn top: a tooth's width and height (`poc.html` .paper). */
const TOOTH_W = 28;
const TOOTH_H = 10;
/** The gap the torn top stands in, between the app half and the paper. */
const TEAR = 18;
/** A checked row rests this long with its check filled before it leaves. */
const CHECK_REST_MS = 250;
/** Then it fades and slides out over this long, this far to the right (only the fade under Reduce Motion). */
const LEAVE_MS = 220;
const LEAVE_SLIDE = 24;

const NONE: ReadonlySet<string> = new Set();
const NO_DUE: ComponentDataByType["upcoming"] = [];

type Collection = AppBundle["collections"][number];

type Props = {
  /** The selected app's bundle; undefined while it loads. */
  bundle: AppBundle | undefined;
  /** The table it lists; undefined while the app loads, or when it has none. */
  collection: Collection | undefined;
  /** The selected app is still loading: its rows are to come. */
  pending: boolean;
  cards: readonly CaptureCard[];
  onDismiss: (key: string) => void;
  /** Opens the app's full list (its data view, on this table). */
  onOpenAll: () => void;
  /** The app half: it scrolls with the rows. */
  header: ReactNode;
  /** While recording, in place of the head and the rows, and the page holds still. */
  listening: ReactNode;
  /** Home's "+" page: the blue paper stays, empty, with no Entries head and no rows. */
  blank?: boolean;
};

/**
 * The paper's torn top, standing on the paper below it, in the app's look. With `cut`, only the white between its teeth,
 * over whatever paper is behind it: Home's, which slides from one app's colour to the next's with its pager.
 */
export function TornTop({ cut = false }: { cut?: boolean }) {
  const look = useLook();
  const { width } = useWindowDimensions();
  const teeth = Math.ceil(width / TOOTH_W);
  const d = Array.from({ length: teeth }, (_, i) => {
    const x = i * TOOTH_W;
    const mid = x + TOOTH_W / 2;
    return cut
      ? `M${x} 0 L${mid} 0 L${x} ${TOOTH_H} Z M${mid} 0 L${x + TOOTH_W} 0 L${x + TOOTH_W} ${TOOTH_H} Z`
      : `M${x} ${TOOTH_H} L${mid} 0 L${x + TOOTH_W} ${TOOTH_H} Z`;
  }).join(" ");
  return (
    <View style={[styles.tear, cut ? styles.tearCut : null]} testID="home-paper-top">
      {cut ? <View style={styles.tearTop} /> : null}
      <Svg width={width} height={TOOTH_H} style={styles.teeth}>
        <Path d={d} fill={cut ? COLORS.bg : look.paper} />
      </Svg>
    </View>
  );
}

/** One row of the list, by what it draws. `first` marks the row that reports its height (useRowRoom). */
type Entry =
  | { key: string; kind: "job"; card: CaptureCard }
  | { key: string; kind: "ghost"; transcript: string }
  | { key: string; kind: "loading" }
  | { key: string; kind: "error" }
  | { key: string; kind: "item"; item: TodayItem }
  | { key: string; kind: "recent"; item: RecentItem; line: boolean }
  | { key: string; kind: "empty" };

export function TodayCard({
  bundle,
  collection,
  pending: appPending,
  cards,
  onDismiss,
  onOpenAll,
  header,
  listening,
  blank = false,
}: Props) {
  const router = useRouter();
  const reduced = useReducedMotion();
  const collectionId = collection?.id ?? "";
  const summary = useCollectionSummary(collectionId);
  /** Checked: its check is filled and it is on its way out (kept in the list, as it was, until it has left). */
  const [leaving, setLeaving] = useState<Leaving>(NO_LEAVING);
  const {
    list,
    checks,
    loading,
    failed: failedRead,
    listAt,
    retry,
    more,
    held,
    count,
  } = useTodayRead(bundle, collection, summary, appPending, leaving);
  const recent = useRecentRead(bundle);
  const routed = useRoutedEntries();
  const fresh = useRemoveFresh(collectionId);
  const listRef = useRef<FlashListRef<Entry>>(null);

  // Marking a to-do done: the rule comes from the table's Upcoming card or to-do widget, never from the words "done" or
  // "status".
  const rule = useMemo(() => (checks && collection ? todoRule(collection, checks) : null), [checks, collection]);
  const { mutateAsync: change } = useUpdateRecord();
  /** Out of the open list (until it is read again without them). */
  const [left, setLeft] = useState<ReadonlySet<string>>(NONE);
  // Once no read holds an entry any more it is forgotten here, so one reopened elsewhere later shows again (adjusted
  // while rendering, as the reads change, not in an effect a frame later).
  const [heldBefore, setHeldBefore] = useState(held);
  if (heldBefore !== held) {
    setHeldBefore(held);
    setLeaving((s) => leavingHeld(s, held));
    setLeft((s) => onlyHeld(s, held));
  }
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [note]);

  const markDone = useCallback(
    (item: TodayItem) => {
      if (!rule) return;
      // Kept as the band drew it, and below which rows, so it stays in place through its fade whatever the reads say.
      const above = aboveOf(list, item.id);
      setLeaving((s) => new Map(s).set(item.id, { item, above }));
      AccessibilityInfo.announceForAccessibility(markedDoneText(rule, item.title));
      // Called once the row's ring has closed: the change is made now. A widget's to-do (a flag rule) shows done at
      // once in every cached widget listing it, the sheet's card too.
      const data = donePatch(rule, doneAtNow());
      change({ id: item.id, collectionId, data, item: flagItem(rule, data), intent: "tick" }).catch(() => {
        // Nothing changed on the server: the row comes back, open, and the quiet toast says so.
        setLeaving((s) => notLeaving(s, item.id));
        setLeft((s) => withoutId(s, item.id));
        setNote(`Couldn't mark it ${rule.label}. Try again.`);
        haptic.error();
      });
    },
    [rule, change, collectionId, list],
  );

  /** A checked row has faded out: it leaves the list, the rows under it closing up. */
  const onLeft = useCallback(
    (id: string) => {
      listRef.current?.prepareForLayoutAnimationRender();
      if (!reduced) LayoutAnimation.configureNext(LayoutAnimation.create(200, "easeInEaseOut", "opacity"));
      setLeft((s) => withId(s, id));
      // It has left: from here on the reads decide (a done item is no longer listed; `left` is let go once unheld).
      setLeaving((s) => notLeaving(s, id));
    },
    [reduced],
  );

  /** How many drawn rows are fading each leaving id now (a remount draws it again before the old one is gone). */
  const fading = useRef(new Map<string, number>());
  const onStart = useCallback((id: string) => {
    fading.current.set(id, (fading.current.get(id) ?? 0) + 1);
  }, []);
  /**
   * A row's fade stopped without finishing (`unmounted`: its row went; else its animation was cancelled): once no drawn
   * row is fading it (checked a moment later, so a remount that starts it over keeps it), it is no longer on its way
   * out, nothing pins it any more and the reads decide. After onLeft or a refused save it is already gone from `leaving`.
   */
  const onStop = useCallback((id: string, unmounted: boolean) => {
    if (unmounted) fading.current.set(id, Math.max(0, (fading.current.get(id) ?? 0) - 1));
    setTimeout(() => {
      if ((fading.current.get(id) ?? 0) > 0) return;
      fading.current.delete(id);
      setLeaving((s) => notLeaving(s, id));
    }, 0);
  }, []);

  // A capture with its own row is not also a pending row.
  const busy = new Set(cards.map((c) => c.captureId).filter(Boolean));
  const pending = mergePending(collectionId, routed, summary.data?.pending).filter((p) => !busy.has(p.captureId));
  // An entry just removed with its ×, or checked off, leaves at once, before the list is read again.
  const kept = list.items.filter((i) => !fresh.gone.has(i.id) && !left.has(i.id));
  // Until the list is read it is built from nothing: no empty line before it lands.
  const read = recent ? recent.read : !!collection && !loading && !failedRead;
  const jobs = [...cards].reverse();
  const total = summary.data?.total;
  const slug = bundle?.app.slug ?? "";
  const tableKey = collection?.key ?? "";
  // A template's table opens its row in its drawer, over Home. Others open the entry's sheet. The row is kept with its
  // app, so another app shown (by its dot, or a capture landing there) closes the drawer and it doesn't come back. A
  // row of Recently added opens in its own list's drawer.
  const [drawer, setDrawer] = useState<{ slug: string; id: string; table: string } | null>(null);
  const drawerRow = drawer?.slug === slug ? drawer : null;
  const setDrawerRow = useCallback(
    (id: string | null, table = tableKey) => setDrawer(id ? { slug, id, table } : null),
    [slug, tableKey],
  );
  const drawerCol = bundle?.collections.find((c) => c.key === drawerRow?.table) ?? collection;
  const drawers = !!tableDataOf(bundle?.app.config)[tableKey];
  const writable = useSession().state === "ready";
  const openEntry = useCallback(
    (id: string) => router.push(LINKS.record(slug, tableKey, id)),
    [router, slug, tableKey],
  );
  const openRow: (id: string) => void = drawers ? setDrawerRow : openEntry;
  // Another app brings another list: back to the top of the page (a capture landing elsewhere moves the app from anywhere).
  const listedSlug = useRef(slug);
  useEffect(() => {
    if (listedSlug.current === slug) return;
    listedSlug.current = slug;
    setDrawer(null);
    listRef.current?.scrollToOffset({ offset: 0, animated: !reduced });
  }, [slug, reduced]);
  // Nothing to show and nothing left out: the table (or its open list) is truly empty.
  const shown = recent ? recent.items.length : kept.length;
  const empty = read && jobs.length === 0 && pending.length === 0 && shown === 0 && (!!recent || !count);
  const above = jobs.length + pending.length;

  const entries: Entry[] =
    listening || blank
      ? []
      : [
          ...jobs.map((card): Entry => ({ key: `job:${card.key}`, kind: "job", card })),
          ...pending.map((p): Entry => ({ key: `ghost:${p.captureId}`, kind: "ghost", transcript: p.transcript })),
          ...((recent ? recent.loading : loading)
            ? Array.from({ length: 2 }, (_, i): Entry => ({ key: `loading:${i}`, kind: "loading" }))
            : []),
          ...((recent ? recent.failed : failedRead) ? [{ key: "error", kind: "error" } as const] : []),
          ...(recent
            ? recent.items.map((item, i): Entry => ({
                key: `recent:${item.id}`,
                kind: "recent",
                item,
                line: i + above > 0,
              }))
            : kept.map((item): Entry => ({ key: `item:${item.id}`, kind: "item", item }))),
          ...(empty ? [{ key: "empty", kind: "empty" } as const] : []),
        ];
  const appName = bundle?.app.name ?? "This app";

  const renderRow = useCallback(
    (entry: Entry) => {
      switch (entry.kind) {
        case "job":
          return <JobRow key={entry.card.key} card={entry.card} onDismiss={onDismiss} listAt={listAt} />;
        case "ghost":
          return <Row lead={<Ring />} title={`“${entry.transcript}”`} meta={NOTIFICATION_STATUS.working} />;
        case "loading":
          return (
            <View style={[styles.row, styles.topLine]} testID="home-today-loading">
              <Skeleton height={14} radius={RADII.sm} style={styles.bar} />
            </View>
          );
        case "error":
          return (
            <View style={[styles.row, styles.topLine]} testID="home-today-error">
              <Text tone="ink3" style={styles.text} numberOfLines={2}>
                {`${appName} did not load.`}
              </Text>
              <PressableScale
                onPress={recent ? recent.retry : retry}
                accessibilityRole="button"
                accessibilityLabel={platformLabel("Try Again")}
                testID="home-today-retry"
              >
                <Text variant="label">{platformLabel("Try Again")}</Text>
              </PressableScale>
            </View>
          );
        case "item":
          return (
            <ItemRow
              // Keyed by the entry, so a recycled row never carries another's moment (its ×, its check, its fade).
              key={entry.item.id}
              item={entry.item}
              todo={list.kind === "todo"}
              rule={rule}
              leaving={leaving.has(entry.item.id)}
              onDone={markDone}
              onLeft={onLeft}
              onStart={onStart}
              onStop={onStop}
              onRemove={fresh.remove}
              onOpen={openRow}
            />
          );
        case "recent":
          return (
            <RecentRow
              key={entry.item.id}
              item={entry.item}
              line={entry.line}
              onOpen={() => setDrawerRow(entry.item.id, entry.item.table)}
            />
          );
        case "empty":
          return (
            <View style={[styles.row, recent ? null : styles.topLine]} testID="home-today-empty">
              <Text tone="ink3" style={HOME_TEXT.day}>
                {recent ? "Nothing added yet" : list.kind === "todo" ? "Nothing open." : "Nothing yet."}
              </Text>
            </View>
          );
      }
    },
    [
      onDismiss,
      listAt,
      appName,
      retry,
      recent,
      setDrawerRow,
      list.kind,
      rule,
      leaving,
      markDone,
      onLeft,
      onStart,
      onStop,
      fresh.remove,
      openRow,
    ],
  );

  const renderItem = useCallback(
    ({ item: entry }: ListRenderItemInfo<Entry>) => <PaperInkProvider>{renderRow(entry)}</PaperInkProvider>,
    [renderRow],
  );

  const onEndReached = useCallback(() => {
    if (!recent && more.hasNext && !more.fetching && !more.failed) more.load();
  }, [more, recent]);

  const head =
    listening ??
    (blank ? null : recent ? (
      <View style={styles.head} testID="home-today">
        <Text style={HOME_TEXT.entries} accessibilityRole="header" numberOfLines={1} testID="home-today-head">
          {recent.heading}
        </Text>
      </View>
    ) : (
      <View style={styles.head} testID="home-today">
        <Text style={HOME_TEXT.entries} accessibilityRole="header" numberOfLines={1} testID="home-today-head">
          Entries
        </Text>
        {collection ? (
          <PressableScale
            onPress={onOpenAll}
            accessibilityRole="link"
            accessibilityLabel={total != null ? `All ${total} in ${collection.label}` : `All ${collection.label}`}
            accessibilityHint="Shows the full list"
            testID="home-today-all"
            style={styles.more}
          >
            {total != null ? (
              <Text style={HOME_TEXT.count} tone="ink3" tabular numberOfLines={1}>
                {String(total)}
              </Text>
            ) : null}
            <Icon name="chevronRight" size={18} tone="ink3" strokeWidth={1.7} />
          </PressableScale>
        ) : null}
      </View>
    ));

  return (
    <View style={styles.page}>
      <FlashList
        ref={listRef}
        testID="home-scroll"
        data={entries}
        renderItem={renderItem}
        keyExtractor={entryKey}
        getItemType={entryType}
        extraData={renderItem}
        ListHeaderComponent={
          <>
            {header}
            <PaperInkProvider>{collection || appPending || listening ? head : null}</PaperInkProvider>
          </>
        }
        ListFooterComponent={
          <PaperInkProvider>
            {/* A first read that failed has its own row and Try Again. Recently added is one page a list: no more to load. */}
            {failedRead || recent ? null : <MoreFoot more={more} />}
          </PaperInkProvider>
        }
        contentContainerStyle={styles.content}
        // While recording the page holds still, as the veil keeps every other page (the recording ends where it began).
        scrollEnabled={!listening}
        contentInsetAdjustmentBehavior="never"
        // A row put back at the top (a to-do whose save was refused, a new capture) shows there: FlashList's default would scroll
        // the list down a row to keep the old first row in place, leaving the new one hidden above the card's top.
        maintainVisibleContentPosition={{ disabled: true }}
        showsVerticalScrollIndicator={false}
        onEndReached={onEndReached}
        onEndReachedThreshold={0.5}
      />
      {(fresh.toast ?? note) ? (
        <PaperInkProvider>
          <QuietToast message={(fresh.toast ?? note)!} testID="home-today-toast" />
        </PaperInkProvider>
      ) : null}
      {drawerRow && bundle && drawerCol ? (
        <RowDrawer
          bundle={bundle}
          col={drawerCol}
          target={{ kind: "row", id: drawerRow.id }}
          canEdit={writable}
          onClose={() => setDrawerRow(null)}
        />
      ) : null}
      <FlowToast />
    </View>
  );
}

const entryKey = (e: Entry) => e.key;
const entryType = (e: Entry) => e.kind;
const withId = (s: ReadonlySet<string>, id: string): ReadonlySet<string> => new Set(s).add(id);
const NO_LEAVING: Leaving = new Map();
/** `s` without the leaving row `id` (the same map when it has none). */
const notLeaving = (s: Leaving, id: string): Leaving => {
  if (!s.has(id)) return s;
  const next = new Map(s);
  next.delete(id);
  return next;
};
/** The leaving rows a read still holds (the same map when it holds them all). */
const leavingHeld = (s: Leaving, held: ReadonlySet<string>): Leaving => {
  if ([...s.keys()].every((id) => held.has(id))) return s;
  return new Map([...s].filter(([id]) => held.has(id)));
};
const withoutId = (s: ReadonlySet<string>, id: string): ReadonlySet<string> => {
  if (!s.has(id)) return s;
  const next = new Set(s);
  next.delete(id);
  return next;
};

/** Paging at the list's foot: a quiet spinner while a page comes, Try Again when one failed, nothing at the end. */
function MoreFoot({ more }: { more: TodayRead["more"] }) {
  const ink = useInk();
  if (more.fetching)
    return (
      <View style={styles.foot} testID="home-today-more">
        <ActivityIndicator color={ink.ink3} accessibilityLabel="Loading more" />
      </View>
    );
  if (more.failed)
    return (
      <View style={[styles.row, styles.topLine]} testID="home-today-more-error">
        <Text tone="ink3" style={styles.text} numberOfLines={2}>
          {"Couldn't load more."}
        </Text>
        <PressableScale
          onPress={more.load}
          accessibilityRole="button"
          accessibilityLabel={platformLabel("Try Again")}
          testID="home-today-more-retry"
        >
          <Text variant="label">{platformLabel("Try Again")}</Text>
        </PressableScale>
      </View>
    );
  return null;
}

/** The most lists Recently added reads: as many as `layout.lists` may name. */
const RECENT_LISTS = 4;

/**
 * Recently added, for an app with `layout.home.recent` (else null): each list's newest added, one page each from the
 * server (`order: "added"`, 50), kept with the table's other reads so a tick or an edit shows here at once, put in one
 * list newest added first (recentList). How long ago is worded against the server's day at the clock's time.
 */
function useRecentRead(bundle: AppBundle | undefined) {
  const found = useMemo(() => (bundle ? homeRecent(bundle) : null), [bundle]);
  const cols = useMemo(
    () =>
      (found?.lists ?? [])
        .flatMap((key) => bundle?.collections.filter((c) => c.key === key) ?? [])
        .slice(0, RECENT_LISTS),
    [found, bundle],
  );
  const newest = (i: number) => ({ enabled: !!cols[i], order: "added" as const });
  // One read a list, a fixed number of them so the hooks keep their order.
  const queries = [
    useCollectionRows(cols[0]?.id ?? "", newest(0)),
    useCollectionRows(cols[1]?.id ?? "", newest(1)),
    useCollectionRows(cols[2]?.id ?? "", newest(2)),
    useCollectionRows(cols[3]?.id ?? "", newest(3)),
  ];
  const reads = queries.slice(0, cols.length);
  const clock = useNow().slice(11, 16);
  const today = bundle?.today ?? "";
  const [d0, d1, d2, d3] = queries.map((q) => q.data);
  const loading = reads.some((r) => r.isPending);
  // Only a first read that failed has nothing to show: a refresh that fails keeps the list it had.
  const failed = reads.some((r) => r.isError && !r.data);
  const read = reads.every((r) => !!r.data);
  const [r0, r1, r2, r3] = queries.map((q) => q.refetch);
  const listed = cols.length;
  const retry = useCallback(
    () => [r0, r1, r2, r3].slice(0, listed).forEach((refetch) => void refetch()),
    [r0, r1, r2, r3, listed],
  );
  // Made again only when a list's rows, the day or the minute change, so the rows aren't drawn afresh on every render.
  return useMemo(() => {
    if (!found) return null;
    const now = Date.parse(zonedInstant(APP_TZ, `${today}T${clock}`) ?? "");
    const pages = [d0, d1, d2, d3];
    const lists = cols.map((col, i) => ({ col, rows: flattenRows(pages[i]) }));
    return {
      heading: found.recent.heading,
      items: recentList(found.recent, lists, today, now),
      loading,
      failed,
      read,
      retry,
    };
  }, [found, cols, today, clock, loading, failed, read, retry, d0, d1, d2, d3]);
}

type TodayRead = {
  list: TodayList;
  /**
   * The card whose rows are to-dos the band can check off: a to-do table's Upcoming card, or a template's to-do widget
   * (open_items, item_board); null for any other table.
   */
  checks: ReturnType<typeof todoCard>;
  loading: boolean;
  /** The read failed with nothing to show: said, never drawn as an empty day. */
  failed: boolean;
  /** When the list last came back from the server (ms). */
  listAt: number;
  retry: () => void;
  /** Paging past the first rows. */
  more: { hasNext: boolean; fetching: boolean; failed: boolean; load: () => void };
  /** The ids every read behind the list holds, loaded pages included. */
  held: ReadonlySet<string>;
  /**
   * Everything the list stands for, shown or not: the table's entries for an entry list (its summary's total), the open
   * to-dos for a to-do list (the widget's open count, the Upcoming card's window total); null while unknown.
   */
  count: number | null;
};

const NO_ENTRIES: CollectionSummary["today"] = { rows: [], sum: null };

/**
 * What the list holds, from a read the server makes for it: nothing is filtered or summed here. An app with
 * `layout.home.entries` lists that table's pages. Any other app made from a template lists its band widget's rows
 * (bandSource: its open to-dos, else its entry list) from the Overview batch the sheet reads too. Otherwise a to-do table
 * lists its Upcoming card's own rows (the same batch: one request, and "open" is what that card shows), and any other
 * table its summary's `today` (today's newest entries, one SQL read).
 * Each goes on a page at a time: the same Upcoming read from its start, or the table's own pages, newest first, without
 * the entries already listed (a widget's entry list too, and a widget's open to-dos when its read holds fewer than the
 * table's open total: the pages' open rows, merged by due day). `held` is every entry any of these reads still holds
 * (for a to-do widget its open rows only, widgetHeld), so a row checked off is hidden only until the server stops
 * listing it as open.
 */
function useTodayRead(
  bundle: AppBundle | undefined,
  collection: Collection | undefined,
  summary: ReturnType<typeof useCollectionSummary>,
  /** The app is still loading. */
  pending: boolean,
  /** Rows checked off here and still on their way out: listed as they were, and held, until they have left. */
  leaving: Leaving,
): TodayRead {
  const configured = bundle ? homeEntries(bundle) : null;
  const components = bundle?.components;
  const widget = useMemo(
    () => (collection && components && !configured ? bandSource(collection, components) : null),
    [collection, components, configured],
  );
  const todo = useMemo(
    () => (collection && components && !configured && !widget ? todoCard(collection, components) : null),
    [widget, collection, components, configured],
  );
  const source = widget ?? todo;
  const overview = useOverviewData(bundle?.app.slug ?? "", undefined, { enabled: source != null });
  const result = source ? overview.data?.components[source.id] : undefined;
  const due = todo && result?.ok ? (result.data as ComponentDataByType["upcoming"]) : NO_DUE;
  const widgetData = widget && result?.ok ? (result.data as ComponentDataByType["widget"]) : null;
  // A widget's entry list pages on through the table's own rows; so do its open to-dos when the table holds more open
  // ones than the widget's own read sends (the server's `total` past its rows).
  const widgetEntries = widget != null && (widgetData == null || widgetData.kind === "entries");
  const widgetTodos =
    widgetData && (widgetData.kind === "open_items" || widgetData.kind === "item_board") ? widgetData : null;
  const widgetBeyond = !!widgetTodos && openBeyond(widgetTodos);
  const last = due.at(-1);
  // The card's window holds more than it lists: the rest are read past its last row.
  const beyond = !!last && last.total > due.length;
  // Paged from the start, keyed by the card alone: checking a row off changes the card's last row, never the pages.
  const upcoming = useUpcomingPages(todo?.id ?? "", { enabled: !!todo && beyond });
  const tablePaged = !source || widgetEntries || widgetBeyond;
  const table = useCollectionRows(collection?.id ?? "", { enabled: tablePaged });
  const today = summary.data?.today;
  // The badges read the clock: the list is made again as the minute turns ("40m left" goes red once it is late).
  const now = useNow();
  const appDay = bundle?.today ?? "";
  const day = overview.data?.today ?? appDay;
  // A row's day is worded against the server's day, as the rest of Home is: its midday (UTC), that same day in the app's zone.
  const appNow = useMemo(() => new Date(`${appDay}T12:00:00Z`), [appDay]);
  const list = useMemo((): TodayList => {
    if (!collection) return { kind: "log", items: [] };
    if (configured) return entriesList(collection, configured, flattenRows(table.data), appDay);
    if (widget) {
      if (widgetTodos && widgetBeyond)
        return pagedTodoList(collection, widget, widgetTodos, flattenRows(table.data), day, now, leaving);
      const own = widgetData
        ? widgetList(collection, widget, widgetData, day, now, leaving)
        : { kind: "log" as const, items: [] };
      if (!widgetEntries) return own;
      const seen = new Set(own.items.map((r) => r.id));
      const older = flattenRows(table.data).filter((r) => !seen.has(r.id));
      return {
        ...own,
        items: [...own.items, ...todayList(collection, { rows: older }, { day: appDay, now: appNow }).items],
      };
    }
    if (!todo) {
      // Today's entries, then the table's newest.
      const rows = (today ?? NO_ENTRIES).rows;
      const seen = new Set(rows.map((r) => r.id));
      const older = flattenRows(table.data).filter((r) => !seen.has(r.id));
      return todayList(collection, { rows: [...rows, ...older] }, { day: appDay, now: appNow });
    }
    const pages: UpcomingRow[] = beyond ? (upcoming.data?.pages.flatMap((p) => p.rows) ?? []) : [];
    const seen = new Set(due.map((r) => r.id));
    return todoList(collection, todo, [...due, ...pages.filter((r) => !seen.has(r.id))], now);
    // `now` also dates the older entries' days.
  }, [
    configured,
    widget,
    widgetData,
    widgetEntries,
    widgetTodos,
    widgetBeyond,
    leaving,
    day,
    todo,
    collection,
    today,
    table.data,
    appDay,
    appNow,
    due,
    beyond,
    upcoming.data,
    now,
  ]);
  const held = useMemo(() => {
    const ids = new Set<string>();
    if (widget && collection)
      return widgetHeld(collection, widget, widgetData, flattenRows(table.data), tablePaged, leaving);
    if (todo) {
      for (const r of due) ids.add(r.id);
      for (const p of upcoming.data?.pages ?? []) for (const r of p.rows) ids.add(r.id);
    } else {
      for (const r of (today ?? NO_ENTRIES).rows) ids.add(r.id);
      for (const r of flattenRows(table.data)) ids.add(r.id);
    }
    return ids;
  }, [widget, widgetData, collection, todo, due, upcoming.data, today, table.data, tablePaged, leaving]);
  const query = source ? overview : summary;
  const pager = todo ? upcoming : table;
  const paging = todo ? beyond : tablePaged;
  const {
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    isFetching,
    isError,
    data: paged,
    fetchNextPage,
  } = pager;
  const load = useCallback(() => void fetchNextPage({ cancelRefetch: false }), [fetchNextPage]);
  const more = useMemo(
    () => ({
      // Before the first page lands there may be more; after it, the server's cursor says.
      hasNext: paging && (paged ? hasNextPage : false),
      fetching: paging && (isFetchingNextPage || (!paged && isFetching)),
      failed: paging && (isFetchNextPageError || (!paged && isError)),
      load: paged ? load : () => void pager.refetch(),
    }),
    [paging, paged, hasNextPage, isFetchingNextPage, isFetching, isFetchNextPageError, isError, load, pager],
  );
  const todayN = (today ?? NO_ENTRIES).rows.length;
  // A plain table waits for its first page when today has nothing, so it never says "Nothing yet" before it has looked.
  const tableWait = !source && !table.data && (!!configured || todayN === 0);
  const count = widgetTodos
    ? openLeft(widgetTodos)
    : todo
      ? (last?.total ?? (result?.ok ? 0 : null))
      : (summary.data?.total ?? null);
  return {
    list,
    checks: widgetData && widgetData.kind !== "entries" ? widget : todo,
    loading: pending || (!!collection && (query.isPending || (tableWait && table.isPending))),
    failed: !!collection && ((query.isError && !query.data) || result?.ok === false || (tableWait && table.isError)),
    listAt: query.dataUpdatedAt,
    retry: () => void query.refetch(),
    more,
    held,
    count,
  };
}

type ItemRowProps = {
  item: TodayItem;
  todo: boolean;
  /** How a to-do is finished, when its table can be (its check); null keeps the plain circle. */
  rule: DoneRule | null;
  /** Checked: the check is filled and the row is on its way out. */
  leaving: boolean;
  onDone: (item: TodayItem) => void;
  /** The row has faded out: it can leave the list. */
  onLeft: (id: string) => void;
  /** Its fade started (it is drawn leaving). */
  onStart: (id: string) => void;
  /** Its fade stopped before the end (`unmounted`, or cancelled): no longer leaving unless drawn again. */
  onStop: (id: string, unmounted: boolean) => void;
  /** Removes the entry: offered by its × for a moment after a capture saved it (store/fresh.ts). */
  onRemove: (id: string) => void;
  /** Opens the entry in its sheet. */
  onOpen: (id: string) => void;
};

/** A to-do's due badge (dueBadge, dueBand) as a row's tone: late red, due within the day amber, later grey. */
const ROW_TONE = { late: "bad", soon: "warn", later: "neutral" } as const satisfies Record<string, RowTone>;

const ItemRow = memo(function ItemRow({
  item,
  todo,
  rule,
  leaving,
  onDone,
  onLeft,
  onStart,
  onStop,
  onRemove,
  onOpen,
}: ItemRowProps) {
  const fresh = useFreshRow(item.id);
  const tinted = useRowTinted(item.id);
  const reduced = useReducedMotion();
  // Checked (its ring closed and the change made): the filled check rests a moment, then the row fades (and slides, unless Reduce Motion is on) out.
  const shown = useSharedValue(1);
  useEffect(() => {
    if (!leaving) {
      shown.set(1);
      return;
    }
    const id = item.id;
    onStart(id);
    shown.set(
      withDelay(
        CHECK_REST_MS,
        withTiming(0, { duration: LEAVE_MS, easing: EASE_OUT, reduceMotion: KEEP_UNDER_REDUCE_MOTION }, (finished) => {
          if (finished) scheduleOnRN(onLeft, id);
          else scheduleOnRN(onStop, id, false);
        }),
      ),
    );
    // Unmounted (or recycled for another row) mid-fade: never left pinned as leaving, unless the row is drawn again
    // (a list re-render can remount it, its fade starting over). After onLeft, or a refused save, this changes nothing.
    return () => onStop(id, true);
  }, [leaving, item.id, shown, onLeft, onStart, onStop]);
  const leave = useAnimatedStyle(() => ({
    opacity: shown.get(),
    transform: reduced ? [] : [{ translateX: (1 - shown.get()) * LEAVE_SLIDE }],
  }));
  const remove = fresh ? (
    <FreshRemoveButton onPress={() => onRemove(item.id)} testID={`home-today-remove-${item.id}`} />
  ) : null;
  return (
    <Animated.View
      entering={FADE_IN}
      exiting={fresh ? FADE_OUT : undefined}
      style={[leave, (fresh || tinted) && styles.fresh]}
      testID={`home-today-row-${item.id}`}
    >
      {todo ? (
        // A to-do as the band draws it: its circle, its title and its due badge, as the list views draw them. Its
        // circle is the check when the table can mark it done (rule): filled while the row is on its way out.
        <TaskRow
          title={item.title}
          due={item.trailing ? { label: item.trailing, tone: ROW_TONE[item.due ?? "later"] } : undefined}
          dueStyle="badge"
          done={leaving}
          onToggle={rule ? () => onDone(item) : undefined}
          toggle={
            rule
              ? {
                  label: markDoneLabel(rule, item.title),
                  pendingLabel: markingLabel(rule),
                  disabled: leaving,
                  testID: `home-today-done-${item.id}`,
                  role: "button",
                  haptic: "light",
                }
              : undefined
          }
          size="paper"
          topLine
          accessory={remove}
          onOpen={() => onOpen(item.id)}
          testID={`home-today-task-${item.id}`}
        />
      ) : (
        <EntryRow
          title={item.title}
          meta={item.meta || undefined}
          trailing={item.trailing || undefined}
          size="paper"
          topLine
          accessory={remove}
          accessibilityLabel={[item.title, item.meta, item.trailingLabel ?? item.trailing].filter(Boolean).join(", ")}
          onPress={() => onOpen(item.id)}
          bodyTestID={`home-today-open-${item.id}`}
        />
      )}
    </Animated.View>
  );
});

/** One capture on its way, inline: the ring while it works, then how it ended; filed ones leave after a moment. */
type JobRowProps = {
  card: CaptureCard;
  onDismiss: (key: string) => void;
  /** When the list below last came back from the server (ms): the row stays until it has, after the save. */
  listAt: number;
};

const JobRow = memo(function JobRow({ card, onDismiss, listAt }: JobRowProps) {
  // It ticks only once the entry is saved; until then the ring and the step the server is on.
  const filed = card.state === "filed";
  const failed = card.state === "failed";
  /** How it ended, drawn as the floating card draws it. */
  const ending = cardEnding(card);
  const status = homeStage(card);
  const outcome = failed && card.error ? `${status}. ${card.error}` : status;
  // Felt and announced when the row draws its tick.
  const latest = useCardOutcome(card, outcome, onDismiss);
  // Filed: the tick rests long enough to be read, then the row gives way to the entry itself, once the list has been
  // read again since the save (so the entry is there to take its place), or after LIST_WAIT_MS whatever happens.
  // As it goes, its paper crumples and flies into the app's name in the header (BinFlight.tsx).
  const filedAt = useRef<number | null>(null);
  const reduced = useReducedMotion();
  const { ref: self, bin } = useBinHandOff();
  const title = cardTitle(card) ?? (card.kind === "voice" ? "Recording" : "Entry");
  const slug = cardAppSlug(card);
  useEffect(() => {
    if (!filed) return;
    filedAt.current ??= Date.now();
    const listed = listAt >= filedAt.current;
    const leave = () =>
      void bin({ key: card.key, slug, title, reduced }).finally(() => dismissCard(card.key, latest.current));
    const timer = setTimeout(leave, listed ? FILED_REST_MS : LIST_WAIT_MS);
    return () => clearTimeout(timer);
  }, [filed, listAt, card.key, latest, bin, slug, title, reduced]);
  const lead = ending ? (
    <Icon name={ENDING_LOOK[ending].icon} size={20} tone={ENDING_LOOK[ending].tone} strokeWidth={2} />
  ) : (
    <Ring />
  );
  return (
    <Animated.View ref={self} collapsable={false} entering={FADE_IN} testID={`job-card-${card.key}`}>
      <Row
        lead={lead}
        title={cardTitle(card) ?? (card.kind === "voice" ? "Recording" : "Entry")}
        meta={failed && card.error ? `${status}. ${card.error}` : status}
        metaTone={ending === "failed" ? "bad" : "ink3"}
        // Everything the floating card would say (its waiting and late notes too), read as one element.
        label={cardLabel(card, cardTitle(card), status)}
        testID={`job-card-body-${card.key}`}
        trailing={
          failed || card.waiting ? (
            <PressableScale
              onPress={() => dismissCard(card.key, onDismiss)}
              accessibilityRole="button"
              accessibilityLabel="Dismiss"
              testID={`job-card-dismiss-${card.key}`}
              style={styles.dismiss}
            >
              <Icon name="close" size={14} tone="ink3" strokeWidth={2} />
            </PressableScale>
          ) : null
        }
      />
    </Animated.View>
  );
});

type RowProps = {
  lead: React.ReactNode;
  title: string;
  meta?: string;
  metaTone?: "ink3" | "bad";
  /** Its own button after the row (dismiss). */
  trailing?: React.ReactNode;
  /** What VoiceOver reads for the row; its words by default. */
  label?: string;
  /** On the row's words: what VoiceOver reads, announced as it changes. */
  testID?: string;
};

/** A capture's row on the paper: the entry row every list draws (EntryRow at the paper's size), its ring or tick first. */
function Row({ lead, title, meta, metaTone = "ink3", trailing, label, testID }: RowProps) {
  return (
    <EntryRow
      lead={lead}
      title={title}
      meta={meta}
      metaTone={metaTone}
      accessory={trailing}
      size="paper"
      topLine
      accessibilityLabel={label ?? [title, meta].filter(Boolean).join(", ")}
      live={!!testID}
      bodyTestID={testID}
    />
  );
}

/** Work in progress: a quiet ring with a white arc going round (standing still under Reduce Motion). */
function Ring() {
  const ink = useInk();
  const reduced = useReducedMotion();
  const turn = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    turn.set(withRepeat(withTiming(1, { duration: 900, easing: Easing.linear }), -1, false));
    return () => cancelAnimation(turn);
  }, [reduced, turn]);
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get() * 360}deg` }] }));
  return (
    <Animated.View style={spin} testID="home-ring">
      <Svg width={20} height={20} viewBox="0 0 20 20">
        <Circle cx={10} cy={10} r={9} fill="none" stroke={ink.ink3} strokeWidth={2} />
        <Circle
          cx={10}
          cy={10}
          r={9}
          fill="none"
          stroke={ink.ink}
          strokeWidth={2}
          strokeLinecap="round"
          strokeDasharray="12.44 56.55"
          rotation={-90}
          origin="10, 10"
        />
      </Svg>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // The paper runs on past the rows, and under the app half's white when the page is pulled down: Home's own ground, in
  // the shown app's colour.
  page: { flex: 1 },
  content: { paddingBottom: PAPER_FOOT },
  tear: { height: TEAR, backgroundColor: COLORS.bg },
  // Cut: clear, white down to the teeth, the paper behind showing through them.
  tearCut: { backgroundColor: "transparent" },
  tearTop: { position: "absolute", left: 0, right: 0, top: 0, bottom: TOOTH_H, backgroundColor: COLORS.bg },
  teeth: { position: "absolute", left: 0, bottom: 0 },
  // `poc.html` .rhead: "Entries" and the count, inset from the phone's edges.
  head: {
    marginHorizontal: SPACE.md,
    paddingTop: 12,
    paddingBottom: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
  },
  more: { height: 30, flexDirection: "row", alignItems: "center", gap: SPACE.xs },
  row: {
    minHeight: ROW_HEIGHT,
    paddingHorizontal: SPACE.md,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
  },
  // The rows' 1 pt top line (ListItem `topLine`) on the empty, failed and loading rows too.
  topLine: { borderTopWidth: 1, borderTopColor: COLORS.paperLine },
  text: { flex: 1, minWidth: 0 },
  dismiss: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  bar: { flex: 1 },
  foot: { minHeight: ROW_HEIGHT, alignItems: "center", justifyContent: "center" },
  fresh: { backgroundColor: COLORS.paperNew },
});
