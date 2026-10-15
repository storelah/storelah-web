// The Logs feed (web logs/LogsFeed.tsx): what was said or typed, grouped by day like a phone's notifications, one row
// per entry with an unread dot for what arrived since the last visit. Days are labelled against the server's clock
// (`now` on the first /api/captures page). `entry` (storelah://logs?entry=<id>) scrolls to that row and highlights it;
// opening an entry is the detail sheet's job (T41b). With `app` (an app id) it is that app's Recordings view: only its
// entries, and no unread dots, since a visit to one app is not a visit to Logs.
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { AppState, RefreshControl, StyleSheet, View } from "react-native";

import { timeOfDay } from "@storelah/shared/logs/days";

import { AppIcon } from "@/features/apps/AppIcon";
import { serverNow, useCaptures, type CapturesPage } from "@/lib/api/queries/captures";
import { isUnread, useLogsVisit } from "@/store/logs-visit";
import { Banner } from "@/ui/Banner";
import type { IconName } from "@/ui/Icon";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { SPACE, type Tone } from "@/ui/tokens";

import { DayHeader, LogRow, Tile, dayItems, type DayItem } from "./LogRow";

export type CaptureRow = CapturesPage["rows"][number];
type Item = DayItem<CaptureRow>;

/** Each status as an icon shape, a tone and words, so it never rests on colour alone (web CaptureLog STATUS). */
const STATUS: Record<string, { icon: IconName; tone: Tone; text: string }> = {
  processing: { icon: "refresh", tone: "ink3", text: "Working on it" },
  saved: { icon: "check", tone: "ok", text: "Saved" },
  confirmed: { icon: "check", tone: "ok", text: "Saved" },
  needs_confirmation: { icon: "help", tone: "warn", text: "Needs confirming" },
  failed: { icon: "close", tone: "ink3", text: "Not saved" },
  discarded: { icon: "minus", tone: "ink3", text: "Discarded" },
};

const isSaved = (c: CaptureRow) => c.status === "saved" || c.status === "confirmed";

/** The row's tile, what it says aloud, and the words after the time (none when the app's icon already says it). */
function describe(c: CaptureRow, highlighted: boolean): { lead: ReactElement; leadLabel: string; outcome: string } {
  const s = STATUS[c.status] ?? STATUS.failed;
  if (isSaved(c) && c.appSlug && c.appName) {
    return {
      lead: <AppIcon app={{ slug: c.appSlug, name: c.appName, icon: c.appIcon }} size={40} />,
      leadLabel: `Saved to ${c.appName}`,
      outcome: "",
    };
  }
  return {
    lead: <Tile icon={s.icon} tone={s.tone} onSurface={highlighted} testID={`log-${c.id}-tile`} />,
    leadLabel: s.text,
    outcome: s.text,
  };
}

function titleOf(c: CaptureRow) {
  if (c.transcript) return `“${c.transcript}”`;
  return c.status === "processing" ? "Listening back…" : "Nothing heard";
}

const getItemType = (item: Item) => item.type;
const keyExtractor = (item: Item) => item.key;

export function LogsFeed({
  entry,
  app,
  bottomInset,
  header,
}: {
  entry?: string;
  /** Limits the feed to one app's entries (the app page's Recordings view). */
  app?: string;
  bottomInset: number;
  header?: ReactElement;
}) {
  const scoped = app != null;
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
  } = useCaptures({ app });
  const markVisited = useLogsVisit((s) => s.markVisited);
  // The last visit as it stood when this visit began: it drives this visit's dots, so recording the visit below does
  // not clear them while the screen is open.
  const [visitStart, setVisitStart] = useState(() => useLogsVisit.getState().lastVisit);

  const rows = useMemo(() => data?.pages.flatMap((p) => p.rows) ?? [], [data]);
  const now = serverNow(data) ?? new Date(dataUpdatedAt).toISOString();
  const items = useMemo(() => dayItems(rows, (c) => c.createdAt, new Date(now)), [rows, now]);

  // As on the web (useLastVisit), the visit is recorded as soon as the screen is shown, so it does not depend on how
  // it is left: a phone usually leaves a tab by going to the background or being killed, which never blurs it. It is
  // recorded again on blur and on going to the background, so entries that arrived meanwhile are not new next time.
  // The newest entry wins over a phone clock running behind the server's.
  const newest = useRef<string | undefined>(undefined);
  const loaded = useRef(false);
  useEffect(() => {
    newest.current = rows[0]?.createdAt;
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
      };
    }, [markVisited, refetch, scoped]),
  );

  const listRef = useRef<FlashListRef<Item>>(null);
  const scrolledTo = useRef<string | null>(null);
  const entryIndex = entry ? items.findIndex((i) => i.type === "row" && i.row.id === entry) : -1;
  useEffect(() => {
    if (!entry || entryIndex < 0 || scrolledTo.current === entry) return;
    // Marked done before scrolling: FlashList v2's scrollToIndex always resolves (never rejects), so a re-render while
    // the animated scroll is under way (a refetch, a page load, focus) must not start another one on top of it. The
    // effect only runs once the entry's row is in `items`; until its page loads, entryIndex stays -1 and nothing scrolls.
    scrolledTo.current = entry;
    void listRef.current?.scrollToIndex({ index: entryIndex, animated: true, viewPosition: 0.5 });
  }, [entry, entryIndex]);

  const renderItem = useCallback(
    ({ item }: { item: Item }) => {
      if (item.type === "header") return <DayHeader label={item.label} />;
      const c = item.row;
      const highlighted = c.id === entry;
      const { lead, leadLabel, outcome } = describe(c, highlighted);
      const time = timeOfDay(c.createdAt);
      return (
        <LogRow
          testID={`log-${c.id}`}
          lead={lead}
          leadLabel={leadLabel}
          title={titleOf(c)}
          meta={outcome ? `${time} · ${outcome}` : time}
          unread={!scoped && isUnread(c.createdAt, visitStart)}
          highlighted={highlighted}
        />
      );
    },
    [visitStart, entry, scoped],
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
  const onEndReached = useCallback(() => {
    if (hasNextPage && !isFetchNextPageError && failedOn.current !== data) loadMore({ cancelRefetch: false });
  }, [hasNextPage, isFetchNextPageError, data, loadMore]);

  return (
    <FlashList
      ref={listRef}
      data={items}
      renderItem={renderItem}
      getItemType={getItemType}
      keyExtractor={keyExtractor}
      extraData={visitStart}
      onEndReached={onEndReached}
      onEndReachedThreshold={0.5}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void onRefresh()} />}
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
              title={scoped ? "Recordings did not load" : "Your logs did not load"}
              message="Check your connection, then try again."
              action={{ label: "Try Again", onPress: () => void refetch() }}
            />
          ) : null}
        </View>
      }
      // Paging says it is working, or that it failed, so the end of the loaded pages never reads as the end of the log.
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
              title="More logs did not load"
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
          <Text tone="ink2" style={styles.pad}>
            {scoped
              ? "Nothing said yet. Tap the orb and talk; it files into this app."
              : "Everything you say or type will be listed here. Tap the orb and talk."}
          </Text>
        ) : null
      }
    />
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: SPACE.md, gap: SPACE.md },
  pad: { padding: SPACE.md, gap: SPACE.md },
  footer: { paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm },
});
