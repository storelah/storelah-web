// The Notifications feed (web notifications/NotificationsFeed.tsx): what was said or typed and the money engine's lines,
// one plain text row per entry named for the app it went into ("Unsaved" when none) with one quiet status, no tile and
// no dot (`board-v59`, round 37). A pill switch under the title picks Today (one list), Coming up or Past (each under
// its days' headings), and the header's "Pick a day" sheet goes to a day's view and to that day (tabs.ts). Days are
// labelled against the server's clock (`now` on the first /api/captures page), and a row's time, which nobody edits,
// reads relative to it (relativeTime, R44 section 3: "41 min ago", "Yesterday, 8:17 pm"). A row opens its detail sheet (app/capture/[id].tsx). `entry`
// (storelah://notifications?entry=<id>) scrolls to that row, highlights it and opens it, once per link. With `app` (an
// app id) it is that app's Recordings view: only its entries, so no app name on each, and no unread dots, since a visit
// to one app is not a visit to Notifications. Its colours follow the ink it is drawn in (dark on Notifications).
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import {
  AppState,
  RefreshControl,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";

import { relativeTime } from "@storelah/shared/format";
import { dayKey } from "@storelah/shared/logs/days";
import { NOTIFICATION_LOAD_FAILED } from "@storelah/shared/logs/notification";

import { heldSaveLine, useHeldSaves } from "@/features/capture/held/saves";
import { fullDate } from "@/renderer/tree/days";
import { LINKS } from "@/lib/links";
import { isNotice, serverNow, useFeed, type FeedRow, type NoticeFeedRow } from "@/lib/api/queries/captures";
import { isUnread, useLogsVisit } from "@/store/logs-visit";
import { Segmented } from "@/renderer/blocks/Segmented";
import { useNotificationsDay } from "@/store/notifications-day";
import { Banner } from "@/ui/Banner";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { SPACE, useInk } from "@/ui/tokens";

import { DayHeader, LogRow, dayItems } from "./LogRow";
import { notificationOf, titleOf } from "./marks";
import {
  DAY_NONE,
  NOTIFICATION_TABS,
  TAB_EMPTY,
  dayIndex,
  tabItems,
  tabOfDay,
  type NotificationTab,
  type TabItem,
} from "./tabs";
import { useWatchCaptures } from "./watch";

export type CaptureRow = Exclude<FeedRow, NoticeFeedRow>;
/** A list item: a day's heading, a row, a picked day with nothing on it, and on Notifications the switch, held at the
 * top as the list scrolls under it, and what a view says when it is empty or loading. */
type Item =
  | TabItem<FeedRow>
  | { type: "switch"; key: string }
  | { type: "empty"; key: string; text: string }
  | { type: "loading"; key: string };

/** Where a row sits in the list: a capture by when it happened, an app row by its live date. */
const rowAt = (row: FeedRow) => (isNotice(row) ? row.shownAt : row.createdAt);

const getItemType = (item: Item) => item.type;
const keyExtractor = (item: Item) => item.key;

export function LogsFeed({
  entry,
  app,
  bottomInset,
  header,
  onScroll,
  onScrollEnd,
}: {
  entry?: string;
  /** Limits the feed to one app's entries (the app page's Recordings view). */
  app?: string;
  bottomInset: number;
  header?: ReactElement;
  /** Every scroll frame (the app page's bar title follows it). */
  onScroll?: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
  /** The list came to rest (a drag or its momentum ended). */
  onScrollEnd?: () => void;
}) {
  const scoped = app != null;
  const ink = useInk();
  const {
    data,
    isPending,
    isError,
    isFetchNextPageError,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    dataUpdatedAt,
  } = useFeed({ app });
  const markVisited = useLogsVisit((s) => s.markVisited);
  const saves = useHeldSaves((s) => s.saves);
  // The last visit as it stood when this visit began: it drives this visit's dots, so recording the visit below does
  // not clear them while the screen is open.
  const [visitStart, setVisitStart] = useState(() => useLogsVisit.getState().lastVisit);

  const rows = useMemo(() => data?.pages.flatMap((p) => p.rows) ?? [], [data]);
  const now = serverNow(data) ?? new Date(dataUpdatedAt).toISOString();
  const today = dayKey(now);
  // Notifications' view and the day picked from its sheet (an app's Recordings has neither: one list by day).
  const [tab, setTab] = useState<NotificationTab>("today");
  const picked = useNotificationsDay((s) => s.picked);
  const pickSeq = useNotificationsDay((s) => s.seq);
  const offer = useNotificationsDay((s) => s.offer);
  // The view moves on its own twice: to the day picked in the sheet, and, for a link to an entry, to the view its day
  // falls in once its row is loaded. Both are adjusted as the render sees them change (not in an effect), from the
  // pick the screen mounted with, so an earlier visit's pick moves nothing.
  const [mountSeq] = useState(() => useNotificationsDay.getState().seq);
  // Home's reminders line asks for Today from its top: the view goes to Today as the render sees it, the list to its
  // top once it shows (below).
  const todaySeq = useNotificationsDay((s) => s.todaySeq);
  const [seenToday, setSeenToday] = useState(() => useNotificationsDay.getState().todaySeq);
  if (!scoped && todaySeq !== seenToday) {
    setSeenToday(todaySeq);
    if (tab !== "today") setTab("today");
  }
  const entryRow = entry ? rows.find((r) => r.id === entry) : undefined;
  const entryTab = !scoped && entryRow ? tabOfDay(dayKey(rowAt(entryRow)), today) : null;
  const [seen, setSeen] = useState<{ entryTab: NotificationTab | null; seq: number }>({
    entryTab: null,
    seq: mountSeq,
  });
  if (!scoped && (entryTab !== seen.entryTab || pickSeq !== seen.seq)) {
    const next =
      pickSeq !== seen.seq && picked
        ? tabOfDay(picked, today)
        : entryTab && entryTab !== seen.entryTab
          ? entryTab
          : tab;
    setSeen({ entryTab, seq: pickSeq });
    if (next !== tab) setTab(next);
  }
  const items = useMemo((): Item[] => {
    if (scoped) return dayItems(rows, rowAt, new Date(now));
    const list = tabItems(rows, rowAt, new Date(now), tab, picked);
    const body: Item[] = isPending
      ? [{ type: "loading", key: "loading" }]
      : data && !list.length
        ? [{ type: "empty", key: `empty-${tab}`, text: TAB_EMPTY[tab] }]
        : list;
    return [{ type: "switch", key: "switch" }, ...body];
  }, [scoped, rows, now, tab, picked, isPending, data]);
  // The sheet shows a dot under each day with something on it, from what is loaded.
  const days = useMemo(() => [...new Set(rows.map((r) => dayKey(rowAt(r))))], [rows]);
  useEffect(() => {
    if (!scoped) offer(days, today);
  }, [scoped, days, today, offer]);
  // Entries still being worked on (here, on the web or another device) flip to their outcome while the screen is open.
  const processing = useMemo(
    () => rows.flatMap((c) => (!isNotice(c) && c.status === "processing" ? [c.id] : [])),
    [rows],
  );
  useWatchCaptures(processing);

  // As on the web (useLastVisit), the visit is recorded as soon as the screen is shown, so it does not depend on how
  // it is left: a phone usually leaves a tab by going to the background or being killed, which never blurs it. It is
  // recorded again on blur and on going to the background, so entries that arrived meanwhile are not new next time.
  // The newest entry wins over a phone clock running behind the server's.
  const newest = useRef<string | undefined>(undefined);
  const loaded = useRef(false);
  useEffect(() => {
    newest.current = rows.find((r) => !isNotice(r))?.createdAt;
    loaded.current = data !== undefined;
  });
  useFocusEffect(
    useCallback(() => {
      const record = () => {
        if (scoped) return;
        const at = new Date().toISOString();
        markVisited(newest.current && newest.current > at ? newest.current : at);
      };
      // Coming back to the tab or the app refetches, so statuses, day labels (the server's `now`) and dots are not
      // stale. The first showing is left to the query's own fetch; `cancelRefetch: false` joins one already running.
      const refresh = () => void refetch({ cancelRefetch: false });
      setVisitStart(useLogsVisit.getState().lastVisit);
      record();
      if (loaded.current) refresh();
      // Only a real departure counts. iOS goes "inactive" without leaving the foreground (Control Center, a call
      // banner, Face ID, a half swipe into the switcher), so that neither records the visit nor, on coming back to
      // "active", clears this visit's dots or refetches. Leaving the app always passes through "background".
      let prev = AppState.currentState;
      const sub = AppState.addEventListener("change", (state) => {
        if (state === "background") record();
        else if (state === "active" && prev === "background") {
          setVisitStart(useLogsVisit.getState().lastVisit);
          refresh();
        }
        prev = state;
      });
      return () => {
        sub.remove();
        record();
        // A day picked is this visit's: next time Notifications opens on Today, with no empty day left in its list.
        // (The day sheet opening blurs it before the pick, so the pick it brings back stays.)
        if (!scoped) useNotificationsDay.getState().clear();
      };
    }, [markVisited, refetch, scoped]),
  );

  // Opening reads the router through a ref, so `open` (and with it renderItem) stays the same across renders: a new
  // renderItem re-renders every row.
  const router = useRouter();
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  });
  const open = useCallback((id: string) => routerRef.current.push(LINKS.capture(id)), []);
  // A link to an entry opens it at once, as the web arrives with it open: the sheet loads the entry itself, so it does
  // not wait for the row's page. Once per link, so coming back to the tab does not open it again.
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (!entry || opened.current === entry) return;
    opened.current = entry;
    open(entry);
  }, [entry, open]);

  const listRef = useRef<FlashListRef<Item>>(null);
  // A day picked in the sheet, once its view shows: that day at the top (Today's view from its top).
  const jumped = useRef(mountSeq);
  const pickedIndex = picked
    ? tabOfDay(picked, today) === "today"
      ? 0
      : dayIndex(items as TabItem<FeedRow>[], picked)
    : -1;
  useEffect(() => {
    if (scoped || !picked || pickSeq === jumped.current || pickedIndex < 0 || tabOfDay(picked, today) !== tab) return;
    jumped.current = pickSeq;
    void listRef.current?.scrollToIndex({ index: pickedIndex, animated: true, viewPosition: 0 });
  }, [scoped, picked, pickSeq, pickedIndex, tab, today]);
  const toppedSeq = useRef(seenToday);
  useEffect(() => {
    if (scoped || toppedSeq.current === todaySeq || tab !== "today") return;
    toppedSeq.current = todaySeq;
    void listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [scoped, todaySeq, tab]);
  const scrolledTo = useRef<string | null>(null);
  const entryIndex = entry ? items.findIndex((i) => i.type === "row" && i.row.id === entry) : -1;
  useEffect(() => {
    if (!entry || entryIndex < 0 || scrolledTo.current === entry) return;
    // Marked done before scrolling: FlashList v2's scrollToIndex always resolves (never rejects), so a re-render while
    // the animated scroll is under way (a refetch, a page load, focus) must not start another one on top of it. Nothing
    // scrolls until the entry's row is in `items`: entryIndex stays -1 until its page loads.
    scrolledTo.current = entry;
    void listRef.current?.scrollToIndex({ index: entryIndex, animated: true, viewPosition: 0.5 });
  }, [entry, entryIndex]);

  const extraData = useMemo(() => ({ visitStart, saves }), [visitStart, saves]);
  const renderItem = useCallback(
    ({ item }: { item: Item }) => {
      if (item.type === "switch")
        return (
          <View style={[styles.switch, { backgroundColor: ink.bg }]}>
            <Segmented large options={NOTIFICATION_TABS} value={tab} onChange={setTab} testID="notifications-switch" />
          </View>
        );
      if (item.type === "loading")
        return (
          <View testID="logs-loading" style={styles.pad}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} height={56} />
            ))}
          </View>
        );
      if (item.type === "empty")
        return (
          <Text tone="ink3" style={styles.empty} testID="notifications-empty">
            {item.text}
          </Text>
        );
      if (item.type === "header") return <DayHeader label={item.label} />;
      if (item.type === "none")
        return (
          <Text tone="ink3" style={styles.none} testID={`notifications-none-${item.day}`}>
            {DAY_NONE}
          </Text>
        );
      const c = item.row;
      if (isNotice(c)) {
        // A row as any other (`board-v59` .nrow): its app and when, then its line. Nothing opens. In an app's own
        // Recordings it keeps its larger words, the date of the row it's about under them.
        return (
          <LogRow
            testID={`notice-${c.id}`}
            label={scoped ? undefined : c.appName}
            title={c.text}
            meta={c.date ? fullDate(c.date) : relativeTime(c.shownAt, now)}
            divider={!item.last}
            line={scoped}
          />
        );
      }
      const n = notificationOf(c);
      // A choice made in the held drawer, still saving in the background (or just saved, or failed): its own words.
      const save = saves[c.id];
      const saving = save ? heldSaveLine(save) : null;
      return (
        <LogRow
          testID={`log-${c.id}`}
          label={scoped ? undefined : save && save.state !== "failed" ? save.appName : n.app}
          title={titleOf(c)}
          meta={relativeTime(c.createdAt, now)}
          status={saving ?? (n.status ? { state: n.state, text: n.status } : undefined)}
          action={save?.state === "failed" ? { label: "Try again", onPress: save.retry } : undefined}
          unread={!scoped && isUnread(c.createdAt, visitStart)}
          highlighted={c.id === entry}
          divider={!item.last}
          onPress={() => open(c.id)}
        />
      );
    },
    [visitStart, entry, scoped, open, saves, tab, ink.bg, now, setTab],
  );

  // The spinner answers a pull only: a background refetch (an invalidation, a remount, Try Again) refreshes quietly.
  const [pulling, setPulling] = useState(false);
  const onRefresh = useCallback(async () => {
    setPulling(true);
    try {
      await refetch();
    } finally {
      setPulling(false);
    }
  }, [refetch]);

  // After a failed page only Try Again asks again: the footer's banner changes the content size, which fires
  // onEndReached, and retrying from there would loop on an outage. The end can be reached twice before the list shows
  // the page loading or failed (FlashList's own check as it commits, then a scroll), and the render's
  // isFetchingNextPage / isFetchNextPageError lag the query (its updates reach React on a later tick). So a failure is
  // also remembered as soon as the request settles, against the pages it failed on: until those change (a refetch, Try
  // Again succeeding), the end does not ask again. A call while the page is still loading joins it
  // (cancelRefetch: false) instead of cancelling it and asking for the same page again.
  const failedOn = useRef<typeof data | null>(null);
  const loadMore = useCallback(
    (o?: { cancelRefetch: boolean }) =>
      void fetchNextPage(o).then((r) => {
        failedOn.current = r.isFetchNextPageError ? r.data : null;
      }),
    [fetchNextPage],
  );
  // Today and Coming up need no older pages once the loaded ones reach back before today; Past and Recordings page on.
  const oldest = rows.at(-1);
  const wantsMore = scoped || tab === "past" || !oldest || dayKey(rowAt(oldest)) >= today;
  const onEndReached = useCallback(() => {
    if (wantsMore && hasNextPage && !isFetchNextPageError && failedOn.current !== data)
      loadMore({ cancelRefetch: false });
  }, [wantsMore, hasNextPage, isFetchNextPageError, data, loadMore]);

  return (
    <FlashList
      ref={listRef}
      data={items}
      renderItem={renderItem}
      getItemType={getItemType}
      keyExtractor={keyExtractor}
      extraData={extraData}
      onEndReached={onEndReached}
      onEndReachedThreshold={0.5}
      onScroll={onScroll}
      scrollEventThrottle={16}
      onScrollEndDrag={onScrollEnd}
      onMomentumScrollEnd={onScrollEnd}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void onRefresh()} tintColor={ink.ink3} />}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ paddingBottom: bottomInset }}
      scrollIndicatorInsets={{ bottom: bottomInset }}
      ListHeaderComponent={
        <View style={styles.top}>
          {header}
          {/* A failed next page keeps the loaded ones: that error is shown at the foot, where the paging happened. */}
          {isError && !isFetchNextPageError ? (
            <Banner
              tone="bad"
              title={scoped ? NOTIFICATION_LOAD_FAILED.recordings : NOTIFICATION_LOAD_FAILED.list}
              message="Check your connection, then try again."
              action={{ label: "Try Again", onPress: () => void refetch() }}
            />
          ) : null}
        </View>
      }
      // Paging says it is working, or that it failed, so the end of the loaded pages never reads as the end of the list.
      // Try Again asks for the failed page only; onEndReached would not fire again until the content changes.
      ListFooterComponent={
        isFetchingNextPage ? (
          <View testID="logs-loading-more" style={styles.footer}>
            <Skeleton height={56} />
          </View>
        ) : isFetchNextPageError ? (
          <View style={styles.footer}>
            <Banner
              tone="bad"
              testID="logs-more-error"
              title={NOTIFICATION_LOAD_FAILED.more}
              message="Check your connection, then try again."
              action={{ label: "Try Again", onPress: () => loadMore() }}
            />
          </View>
        ) : null
      }
      ListEmptyComponent={
        isPending ? (
          <View testID="logs-loading" style={styles.pad}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} height={56} />
            ))}
          </View>
        ) : data ? (
          // Only an app's Recordings comes here empty: Notifications' list always holds its switch.
          <Text tone="ink2" style={styles.pad}>
            Nothing said yet. Tap the orb and talk; it saves into this app.
          </Text>
        ) : null
      }
    />
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: SPACE.md, gap: SPACE.md },
  // `.n-seg`: 14 above the switch, 9 under it, on the page's own ground so rows pass under it.
  switch: { paddingHorizontal: SPACE.md, paddingTop: 14, paddingBottom: 9 },
  // `.n-empty`: 40 above and below, centred, 17/22 in the quiet ink.
  empty: { paddingVertical: 40, textAlign: "center", fontSize: 17, lineHeight: 22 },
  // `.n-none`: 15/20, under its day's heading.
  none: { paddingHorizontal: SPACE.md, fontSize: 15, lineHeight: 20 },
  pad: { padding: SPACE.md, gap: SPACE.md },
  footer: { paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm },
});
