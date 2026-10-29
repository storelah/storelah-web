// Home's Today list: what the selected app holds for today (today's entries with their sum, or a to-do app's open
// tasks), the capture rows of what is being saved right now on top. It sits straight on the dark band, no card: its
// head is one line, "Recent", beside the table's count in quiet words ("26 ›"), which opens the table's full list (Data
// on that table); a 1 pt line on top of every row, the first included, none after the last. A row opens its entry in
// the record sheet, drawn on the band's dark (app/record/[id].tsx); a to-do's check still ticks it.
// The capture rows are the dock's cards (features/capture/queue.ts), drawn inline instead of floating over the page, in
// the floating card's own words (homeStage): a ring, what was heard and the step the server is on ("Understanding what
// you want", "Choosing where to save", then "Saving…" once it is in its table), a tick once saved, then gone, leaving
// the entry in the list. An entry still being saved with no card here (sent from elsewhere) reads "Saving…" too. Their
// look, haptics and VoiceOver announcements are the floating cards' own (ENDING_LOOK, useCardOutcome); one that ended
// without a save stays FAILED_STAY_MS and can be dismissed.
//
// At rest the list shows as many whole rows as fit over the orb, the newest entries whatever their day (an entry list
// reads the table's first page beside today's), spread evenly down to the dock's gap (restRow) so the rows never bunch
// at the top; the head's count already says how many there are, so nothing under them repeats it. "Nothing yet" only
// when the table has no entry at all. Raised with the band (features/home/drawer.tsx) it holds every entry in one
// virtualised list (FlashList) and loads more as its end nears, a quiet spinner at its foot while a page comes: a to-do
// table's open tasks in its Upcoming card's order (the card's own rows, then pages of the same read from its start
// without them, GET /api/components/:id/upcoming), any other table's entries (today's, then the table's pages newest
// first, GET /api/collections/:id/rows) under day headers that carry each day's total (dayLines).
//
// A to-do row's check marks it done when its table can (records/mark-done.ts: the Upcoming card's status field and
// done value, or a template's to-do widget's done flag and when, never a hard-coded "done") after the row's own ring
// (TaskRow): a tap draws a ring round the check like a short timer, the title reading done, and a second tap meanwhile
// takes it back with nothing saved. When the ring closes the check fills, the entry's status is written (PATCH
// /api/records/:id, the same write as the widget's own tick) and the row fades and slides out of the open list. So
// there is nothing to undo: a save the server refuses puts the row back and says so in the quiet toast.
// An app made from a template lists its band widget's rows (bandSource): a to-do widget's open items, or an entry
// list's rows. Raised, either goes on through the table's own pages: an entry list always, a to-do widget when the table
// has more open ones than its read sends (its `total`; the server caps that read), those pages' open rows merged in due
// order.
import { FlashList, type FlashListRef, type ListRenderItemInfo } from "@shopify/flash-list";
import { useRouter } from "expo-router";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  LayoutAnimation,
  StyleSheet,
  View,
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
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
import Svg, { Circle } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";

import type { CaptureCard } from "@storelah/shared/capture/queue-core";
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
import { TODAY_ROWS } from "@storelah/shared/records/shape";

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
import { useFreshRow } from "@/store/fresh";
import { mergePending, useRoutedEntries } from "@/store/pending";
import { label as platformLabel } from "@/ui/copy";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/Icon";
import { EASE_OUT, FADE_IN, FADE_OUT, KEEP_UNDER_REDUCE_MOTION } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { QuietToast, TOAST_MS } from "@/ui/Toast";
import { HOME, RADII, SPACE, TEXT, useInk, WIDGET } from "@/ui/tokens";

import { useBinHandOff } from "./BinFlight";
import { DrawerScroller } from "./drawer";
import { bandRows, restRow } from "./layout";
import {
  aboveOf,
  bandSource,
  dayLines,
  homeStage,
  onlyHeld,
  stillSaving,
  todayList,
  todoCard,
  todoList,
  todoRule,
  pagedTodoList,
  widgetHeld,
  widgetList,
  type Leaving,
  type TodayItem,
  type TodayList,
} from "./today";

/**
 * Every row's height: the band row's (EntryRow and TaskRow at size "band"), with or without a second line, so the rows
 * that fit are counted exactly.
 */
const ROW_HEIGHT = WIDGET.row.band;
/**
 * The head's one line (the heading role's line), held by its words' box (not the head, whose padding is in its height):
 * a head still loading is as tall as a loaded one, so its rows land where the list's will.
 */
const HEAD_MIN = TEXT.heading.lineHeight;
/** A day's header in the raised list ("Today  RM 34.00"). */
const DAY_HEAD = 32;
/** The longest a filed row waits for the list to show its entry. */
const LIST_WAIT_MS = 4_000;
/** A checked row rests this long with its check filled before it leaves. */
const CHECK_REST_MS = 250;
/** Then it fades and slides out over this long, this far to the right (only the fade under Reduce Motion). */
const LEAVE_MS = 220;
const LEAVE_SLIDE = 24;

const NONE: ReadonlySet<string> = new Set();
const NO_DUE: ComponentDataByType["upcoming"] = [];

/** The band raised like a drawer (HomeScreen): whether it is, the card's room then, and raising it without a drag. */
export type TodayDrawer = {
  /** The band is up or on its way: the list holds every entry and scrolls. */
  open: boolean;
  /** The card's height with the band all the way up (pt): from its head to the screen's foot. */
  room: number;
  /** Room left under the last row for the floating bar (pt), once raised. */
  bottomInset: number;
  /** Raises (true) or lowers the band without a drag: VoiceOver's actions on the card's head. */
  onToggle: (open: boolean) => void;
};

type Props = {
  bundle: AppBundle;
  collection: AppBundle["collections"][number];
  cards: readonly CaptureCard[];
  onDismiss: (key: string) => void;
  /** Opens the app's full list (its data view, on this table). */
  onOpenAll: () => void;
  /**
   * The height the card may take (pt): under the sheet, above the tab bar. It lists as many whole rows as fit, never a
   * row cut in half; unknown, up to TODAY_ROWS.
   */
  room?: number;
  /** The band's drawer: without one the list stays at its resting rows. */
  drawer?: TodayDrawer;
};

/**
 * How many rows the card has room for: from `room`, less its head as drawn (it grows with the text size), in rows as
 * tall as its first one is drawn on its own (every row is as tall: ROW_HEIGHT, or more with larger text). At least one,
 * so a capture on its way always shows. `drawnRef` holds the height the rows are drawn at now (restRow): a row measured
 * at that height was stretched to it, so only a taller one says its own height; the spread never feeds back into it.
 */
function useRowRoom(room: number | undefined) {
  const [head, setHead] = useState(HEAD_MIN + SPACE.sm);
  const [row, setRow] = useState<number>(ROW_HEIGHT);
  const drawnRef = useRef<number>(ROW_HEIGHT);
  const onHead = useCallback((e: LayoutChangeEvent) => setHead(e.nativeEvent.layout.height), []);
  const onRow = useCallback((e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    setRow((r) => (drawnRef.current > r + 0.5 && h <= drawnRef.current + 0.5 ? r : Math.max(ROW_HEIGHT, h)));
  }, []);
  const rows = room == null ? TODAY_ROWS : bandRows(room, head, row, TODAY_ROWS);
  return { rows, head, row, onHead, onRow, drawnRef };
}

/** One row of the list, by what it draws. `first` marks the row that reports its height (useRowRoom). */
type Entry =
  | { key: string; kind: "job"; card: CaptureCard; first: boolean }
  | { key: string; kind: "ghost"; transcript: string }
  | { key: string; kind: "loading" }
  | { key: string; kind: "error" }
  | { key: string; kind: "item"; item: TodayItem; first: boolean }
  | { key: string; kind: "day"; label: string; total: string | null }
  | { key: string; kind: "empty" };

export function TodayCard({ bundle, collection, cards, onDismiss, onOpenAll, room: space, drawer }: Props) {
  const { rows: full, head, onHead, onRow, row, drawnRef } = useRowRoom(space);
  const router = useRouter();
  const open = drawer?.open ?? false;
  const reduced = useReducedMotion();
  const summary = useCollectionSummary(collection.id);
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
  } = useTodayRead(bundle, collection, summary, open, leaving);
  const routed = useRoutedEntries();
  const fresh = useRemoveFresh(collection.id);
  const listRef = useRef<FlashListRef<Entry>>(null);

  // Marking a to-do done: the rule comes from the table's Upcoming card or to-do widget, never from the words "done" or
  // "status".
  const rule = useMemo(() => (checks ? todoRule(collection, checks) : null), [checks, collection]);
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
      change({ id: item.id, collectionId: collection.id, data, item: flagItem(rule, data), intent: "tick" }).catch(() => {
        // Nothing changed on the server: the row comes back, open, and the quiet toast says so.
        setLeaving((s) => notLeaving(s, item.id));
        setLeft((s) => withoutId(s, item.id));
        setNote(`Couldn't mark it ${rule.label}. Try again.`);
        haptic.error();
      });
    },
    [rule, change, collection.id, list],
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
  const pending = mergePending(collection.id, routed, summary.data?.pending).filter((p) => !busy.has(p.captureId));
  // A routed entry that then ended another way (held, or not filled in) gets a card of its own (`<key>:final`): the
  // routed row it replaces goes, as the floating card would have flown off already.
  useEffect(() => {
    for (const c of cards)
      if (c.routed && !c.result && cards.some((o) => o.key === `${c.key}:final`)) dismissCard(c.key, onDismiss);
  }, [cards, onDismiss]);
  // An entry just removed with its ×, or checked off, leaves at once, before the list is read again.
  const kept = list.items.filter((i) => !fresh.gone.has(i.id) && !left.has(i.id));
  // Until the list is read it is built from nothing: no empty line before it lands.
  const read = !loading && !failedRead;
  /** The capture rows and entries shown when the list holds `cap` rows: newest first, captures on top. */
  const shown = (cap: number) => {
    const jobN = Math.min(cards.length, cap);
    const ghostN = Math.min(pending.length, Math.max(0, cap - jobN));
    return { jobN, ghostN, itemN: Math.min(kept.length, Math.max(0, cap - jobN - ghostN)) };
  };
  const rows = full;
  // At rest only the rows that fit; raised, all of them.
  const cap = open ? Infinity : rows;
  const { jobN, ghostN, itemN } = shown(cap);
  const jobs = [...cards].reverse().slice(0, jobN);
  const ghosts = pending.slice(0, ghostN);
  const items = kept.slice(0, itemN);
  const total = summary.data?.total;
  // At rest the rows share the band's room evenly once they fill it (restRow); the raised list keeps that height.
  const filled = kept.length + cards.length + pending.length >= rows;
  const rowH = restRow((space ?? 0) - head, rows, row, filled);
  useLayoutEffect(() => {
    drawnRef.current = rowH;
  }, [drawnRef, rowH]);
  const slug = bundle.app.slug;
  const tableKey = collection.key;
  const openRow = useCallback(
    (id: string) => router.push(LINKS.record(slug, tableKey, id, true)),
    [router, slug, tableKey],
  );
  // Raised, an entry list reads under day headers with each day's total.
  const lines = open && list.kind === "log" ? dayLines(items, bundle.today, list.sum) : null;
  const itemEntries: Entry[] = lines
    ? lines.map((l, i): Entry =>
        l.kind === "day"
          ? { key: `day:${l.day}`, kind: "day", label: l.label, total: l.total }
          : { key: `item:${l.item.id}`, kind: "item", item: l.item, first: i === 0 && jobs.length === 0 },
      )
    : items.map((item, i): Entry => ({
        key: `item:${item.id}`,
        kind: "item",
        item,
        first: i === 0 && jobs.length === 0,
      }));
  // Nothing to show and nothing left out: the table (or its open list) is truly empty.
  const empty = read && jobs.length === 0 && ghosts.length === 0 && kept.length === 0 && !count;

  const entries: Entry[] = [
    ...jobs.map((card, i): Entry => ({ key: `job:${card.key}`, kind: "job", card, first: i === 0 })),
    ...ghosts.map((p): Entry => ({ key: `ghost:${p.captureId}`, kind: "ghost", transcript: p.transcript })),
    ...(loading
      ? Array.from({ length: Math.min(2, rows) }, (_, i): Entry => ({ key: `loading:${i}`, kind: "loading" }))
      : []),
    ...(failedRead ? [{ key: "error", kind: "error" } as const] : []),
    ...itemEntries,
    ...(empty ? [{ key: "empty", kind: "empty" } as const] : []),
  ];

  const renderItem = useCallback(
    ({ item: entry }: ListRenderItemInfo<Entry>) => {
      switch (entry.kind) {
        case "job":
          return (
            <JobRow
              key={entry.card.key}
              card={entry.card}
              onDismiss={onDismiss}
              listAt={listAt}
              onLayout={entry.first ? onRow : undefined}
            />
          );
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
                {`${bundle.app.name} did not load.`}
              </Text>
              <PressableScale
                onPress={retry}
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
              height={rowH}
              onLayout={entry.first ? onRow : undefined}
            />
          );
        case "day":
          return (
            <View style={styles.day} accessibilityRole="header" testID={`home-today-day-${entry.key.slice(4)}`}>
              <Text variant="caption" tone="ink3" numberOfLines={1} style={styles.text}>
                {entry.label}
              </Text>
              {entry.total ? (
                <Text variant="caption" tone="ink3" tabular numberOfLines={1}>
                  {entry.total}
                </Text>
              ) : null}
            </View>
          );
        case "empty":
          return (
            <View style={[styles.row, styles.topLine]} testID="home-today-empty">
              <Text tone="ink3">{list.kind === "todo" ? "Nothing open" : "Nothing yet"}</Text>
            </View>
          );
      }
    },
    [
      onDismiss,
      listAt,
      onRow,
      bundle.app.name,
      retry,
      list.kind,
      rule,
      leaving,
      markDone,
      onLeft,
      onStart,
      onStop,
      fresh.remove,
      openRow,
      rowH,
    ],
  );

  const onEndReached = useCallback(() => {
    if (open && more.hasNext && !more.fetching && !more.failed) more.load();
  }, [open, more]);

  // The rows the band has room for at rest, in the band's flow; the list itself reaches past them, down to the screen's
  // foot once raised, so raising the band only moves it (no list grows a frame at a time).
  const restHeight = (open ? Math.min(entries.length, rows) : entries.length) * rowH;
  const listHeight = drawer ? Math.max(restHeight, drawer.room - head) : restHeight;
  const actions = drawer
    ? [open ? { name: "collapse", label: "Show less" } : { name: "expand", label: "Show all" }]
    : undefined;
  const onAction = (e: AccessibilityActionEvent) => {
    const expand = e.nativeEvent.actionName === "expand";
    // Lowered from wherever it was scrolled to: back at its top, as a drag would have left it.
    if (!expand) listRef.current?.scrollToOffset({ offset: 0, animated: false });
    drawer?.onToggle(expand);
  };

  return (
    <View style={styles.card} testID="home-today">
      <View onLayout={onHead}>
        <View style={styles.head} testID="home-today-head">
          <View
            style={styles.title}
            accessible
            accessibilityRole="header"
            accessibilityActions={actions}
            onAccessibilityAction={onAction}
          >
            <Text variant="heading" tone="ink3" accessibilityRole="none" numberOfLines={1}>
              Recent
            </Text>
          </View>
          {/* One line high, centred on the heading's line; PressableScale grows its touch area to 44 pt. */}
          <PressableScale
            onPress={onOpenAll}
            accessibilityRole="link"
            accessibilityLabel={
              total != null ? `${collection.label}, all ${total} in ${bundle.app.name}` : `All ${collection.label}`
            }
            accessibilityHint="Shows the full list"
            testID="home-today-all"
            style={styles.more}
          >
            {total != null ? (
              <Text variant="label" tone="ink3" tabular style={styles.countText} numberOfLines={1}>
                {String(total)}
              </Text>
            ) : null}
            <Icon name="chevronRight" size={18} tone="ink3" strokeWidth={1.7} />
          </PressableScale>
        </View>
      </View>
      <View style={{ height: restHeight }}>
        <FlashList
          ref={listRef}
          data={entries}
          renderItem={renderItem}
          keyExtractor={entryKey}
          getItemType={entryType}
          extraData={renderItem}
          renderScrollComponent={drawer ? DrawerScroller : undefined}
          style={{ ...styles.list, height: listHeight }}
          contentContainerStyle={open && drawer ? { paddingBottom: drawer.bottomInset } : undefined}
          scrollEventThrottle={16}
          // Pulled down at its top, the band follows the finger instead of the list bouncing.
          bounces={false}
          overScrollMode="never"
          // A row put back at the top (a to-do whose save was refused, a new capture) shows there: FlashList's default would scroll
          // the list down a row to keep the old first row in place, leaving the new one hidden above the card's top.
          maintainVisibleContentPosition={{ disabled: true }}
          showsVerticalScrollIndicator={open}
          onEndReached={onEndReached}
          onEndReachedThreshold={0.5}
          ListFooterComponent={open ? <MoreFoot more={more} /> : null}
        />
      </View>
      {(fresh.toast ?? note) ? <QuietToast message={(fresh.toast ?? note)!} testID="home-today-toast" /> : null}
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
  /** Paging past the first rows, once the band is raised. */
  more: { hasNext: boolean; fetching: boolean; failed: boolean; load: () => void };
  /** The ids every read behind the list holds, loaded pages included (read or not while the band is down). */
  held: ReadonlySet<string>;
  /**
   * Everything the list stands for, shown or not: the table's entries for an entry list (its summary's total), the open
   * to-dos for a to-do list (the widget's open count, the Upcoming card's window total); null while unknown.
   */
  count: number | null;
};

const NO_ENTRIES: CollectionSummary["today"] = { rows: [], sum: null };

/**
 * What the card lists, from a read the server makes for it: nothing is filtered or summed here. An app made from a
 * template lists its band widget's rows (bandSource: its open to-dos, else its entry list) from the Overview batch the
 * sheet reads too. Otherwise a to-do table lists its Upcoming card's own rows (the same batch: one request, and "open"
 * is what that card shows), and any other table its summary's `today` (today's newest entries and the day's sum, one
 * SQL read).
 * `open` (the band raised) goes on past them, a page at a time: the same Upcoming read from its start, or the table's
 * own pages, newest first, without the entries already listed (a widget's entry list too, and a widget's open to-dos
 * when its read holds fewer than the table's open total: the pages' open rows, merged by due day). `held` is every entry
 * any of these reads still holds (the pages too while the band is down; for a to-do widget its open rows only,
 * widgetHeld), so a row checked off is hidden only until the server stops listing it as open.
 */
function useTodayRead(
  bundle: AppBundle,
  collection: Props["collection"],
  summary: ReturnType<typeof useCollectionSummary>,
  open: boolean,
  /** Rows checked off here and still on their way out: listed as they were, and held, until they have left. */
  leaving: Leaving,
): TodayRead {
  const widget = useMemo(() => bandSource(collection, bundle.components), [collection, bundle.components]);
  const todo = useMemo(
    () => (widget ? null : todoCard(collection, bundle.components)),
    [widget, collection, bundle.components],
  );
  const source = widget ?? todo;
  const overview = useOverviewData(bundle.app.slug, undefined, { enabled: source != null });
  const result = source ? overview.data?.components[source.id] : undefined;
  const due = todo && result?.ok ? (result.data as ComponentDataByType["upcoming"]) : NO_DUE;
  const widgetData = widget && result?.ok ? (result.data as ComponentDataByType["widget"]) : null;
  // A widget's entry list pages on through the table's own rows once raised; so do its open to-dos when the table holds
  // more open ones than the widget's own read sends (the server's `total` past its rows).
  const widgetEntries = widget != null && (widgetData == null || widgetData.kind === "entries");
  const widgetTodos =
    widgetData && (widgetData.kind === "open_items" || widgetData.kind === "item_board") ? widgetData : null;
  const widgetBeyond = !!widgetTodos && openBeyond(widgetTodos);
  const last = due.at(-1);
  // The card's window holds more than it lists: the rest are read past its last row.
  const beyond = !!last && last.total > due.length;
  // Paged from the start, keyed by the card alone: checking a row off changes the card's last row, never the pages.
  const upcoming = useUpcomingPages(todo?.id ?? "", { enabled: open && !!todo && beyond });
  const tablePaged = !source || widgetEntries || widgetBeyond;
  // A plain table's entry list reads its first page at rest too: the newest entries, whatever their day.
  const table = useCollectionRows(collection.id, { enabled: (open && tablePaged) || !source });
  const today = summary.data?.today;
  // The badges read the clock: the list is made again as the minute turns ("40m left" goes red once it is late).
  const now = useNow();
  const day = overview.data?.today ?? bundle.today;
  const list = useMemo(() => {
    if (widget) {
      if (widgetTodos && open && widgetBeyond)
        return pagedTodoList(collection, widget, widgetTodos, flattenRows(table.data), day, now, leaving);
      const own = widgetData
        ? widgetList(collection, widget, widgetData, day, now, leaving)
        : { kind: "log" as const, items: [] };
      if (!open || !widgetEntries) return own;
      const seen = new Set(own.items.map((r) => r.id));
      const older = flattenRows(table.data).filter((r) => !seen.has(r.id));
      return {
        ...own,
        items: [
          ...own.items,
          ...todayList(collection, { rows: older }, { day: bundle.today, now: new Date(), grouped: true }).items,
        ],
      };
    }
    if (!todo) {
      // Today's entries, then the table's newest (its first page at rest, every page loaded once raised).
      const rows = (today ?? NO_ENTRIES).rows;
      const seen = new Set(rows.map((r) => r.id));
      const older = flattenRows(table.data).filter((r) => !seen.has(r.id));
      return todayList(
        collection,
        { rows: [...rows, ...older] },
        { day: bundle.today, now: new Date(), grouped: open },
      );
    }
    const pages: UpcomingRow[] = open && beyond ? (upcoming.data?.pages.flatMap((p) => p.rows) ?? []) : [];
    const seen = new Set(due.map((r) => r.id));
    return todoList(collection, todo, [...due, ...pages.filter((r) => !seen.has(r.id))], now);
    // `now` also dates the older entries' days.
  }, [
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
    open,
    table.data,
    bundle.today,
    due,
    beyond,
    upcoming.data,
    now,
  ]);
  const held = useMemo(() => {
    const ids = new Set<string>();
    if (widget) return widgetHeld(collection, widget, widgetData, flattenRows(table.data), open && tablePaged, leaving);
    if (todo) {
      for (const r of due) ids.add(r.id);
      for (const p of upcoming.data?.pages ?? []) for (const r of p.rows) ids.add(r.id);
    } else {
      for (const r of (today ?? NO_ENTRIES).rows) ids.add(r.id);
      for (const r of flattenRows(table.data)) ids.add(r.id);
    }
    return ids;
  }, [widget, widgetData, collection, todo, due, upcoming.data, today, table.data, open, tablePaged, leaving]);
  const query = source ? overview : summary;
  const pager = todo ? upcoming : table;
  const paging = open && (todo ? beyond : tablePaged);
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
  const tableWait = !source && todayN === 0 && !table.data;
  const count = widgetTodos
    ? openLeft(widgetTodos)
    : todo
      ? (last?.total ?? (result?.ok ? 0 : null))
      : (summary.data?.total ?? null);
  return {
    list,
    checks: widgetData && widgetData.kind !== "entries" ? widget : todo,
    loading: query.isPending || (tableWait && table.isPending),
    failed: (query.isError && !query.data) || result?.ok === false || (tableWait && table.isError),
    listAt: query.dataUpdatedAt,
    retry: () => void query.refetch(),
    more,
    held,
    count,
  };
}

/**
 * The card while the selected app is still loading: its capture rows (so a capture in progress keeps its row when Home
 * moves to another app) over a placeholder for the list.
 */
export function TodayCardLoading({ cards, onDismiss, room: space }: Pick<Props, "cards" | "onDismiss" | "room">) {
  const { rows, onHead } = useRowRoom(space);
  const jobs = [...cards].reverse().slice(0, rows);
  return (
    <View style={styles.card} testID="home-today-loading-card">
      <View style={styles.head} onLayout={onHead} testID="home-today-head">
        <View style={styles.title}>
          <Skeleton height={14} radius={RADII.sm} style={styles.headBar} />
        </View>
      </View>
      {jobs.map((card, i) => (
        <JobRow key={card.key} card={card} onDismiss={onDismiss} listAt={0} />
      ))}
      {jobs.length < rows ? <Placeholder rows={Math.min(2, rows - jobs.length)} /> : null}
    </View>
  );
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
  /** The row's height (restRow). */
  height: number;
  onLayout?: (e: LayoutChangeEvent) => void;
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
  height,
  onLayout,
}: ItemRowProps) {
  const fresh = useFreshRow(item.id);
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
      onLayout={onLayout}
      style={leave}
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
          size="band"
          minHeight={height}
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
          size="band"
          minHeight={height}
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
  /** The first row reports its height: the card counts its room in rows that tall. */
  onLayout?: (e: LayoutChangeEvent) => void;
};

const JobRow = memo(function JobRow({ card, onDismiss, listAt, onLayout }: JobRowProps) {
  // Routed: the entry is in its table but still being filled in. The row stays (the floating card flies off here) so
  // nothing blinks out before the entry itself lands in the list; it ticks once the save is final.
  const routed = stillSaving(card);
  const filed = card.state === "filed" && !routed;
  const failed = card.state === "failed";
  /** How it ended, drawn as the floating card draws it; a routed row is still on its way here. */
  const ending = routed ? null : cardEnding(card);
  const status = homeStage(card);
  const outcome = failed && card.error ? `${status}. ${card.error}` : status;
  // Felt and announced when the row draws its tick, not when the card is routed (it still says "Saving…" then).
  const latest = useCardOutcome(routed ? { ...card, state: "thinking" } : card, outcome, onDismiss);
  // Filed: the tick rests long enough to be read, then the row gives way to the entry itself, once the list has been
  // read again since the save (so the entry is there to take its place), or after LIST_WAIT_MS whatever happens.
  // As it goes, its paper crumples and flies into the app's name in the switcher (BinFlight.tsx).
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
    <Animated.View
      ref={self}
      collapsable={false}
      entering={FADE_IN}
      testID={`job-card-${card.key}`}
      onLayout={onLayout}
    >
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

/** A capture's row on the band: the entry row every list draws (EntryRow at the band's size), its ring or tick first. */
function Row({ lead, title, meta, metaTone = "ink3", trailing, label, testID }: RowProps) {
  return (
    <EntryRow
      lead={lead}
      title={title}
      meta={meta}
      metaTone={metaTone}
      accessory={trailing}
      size="band"
      topLine
      accessibilityLabel={label ?? [title, meta].filter(Boolean).join(", ")}
      live={!!testID}
      bodyTestID={testID}
    />
  );
}

/** Work in progress: a grey ring with a blue arc going round (standing still under Reduce Motion). */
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
          stroke={HOME.active}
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

function Placeholder({ rows = 2 }: { rows?: number }) {
  return (
    <View testID="home-today-loading">
      {Array.from({ length: rows }, (_, i) => i).map((i) => (
        <View key={i} style={[styles.row, styles.topLine]}>
          <Skeleton height={14} radius={RADII.sm} style={styles.bar} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // No card: the list sits on the band, its edges level with the switcher's.
  card: { marginHorizontal: SPACE.md },
  // Its one line and the count beside it; the first row's top line parts it from the rows.
  head: {
    paddingBottom: SPACE.sm,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
  },
  // One line tall whatever it holds (HEAD_MIN): the loading bar sits in its middle.
  title: { flex: 1, minWidth: 0, minHeight: HEAD_MIN, justifyContent: "center" },
  headBar: { width: 140 },
  // As tall as the heading's line, so the head stays one line high.
  more: { height: HEAD_MIN, flexDirection: "row", alignItems: "center", gap: SPACE.xs },
  countText: { maxWidth: 100 },
  row: { minHeight: ROW_HEIGHT, flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  // The rows' 1 pt top line (ListItem `topLine`) on the empty, failed and loading rows too.
  topLine: { borderTopWidth: 1, borderTopColor: HOME.hairline },
  text: { flex: 1, minWidth: 0 },
  dismiss: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  bar: { flex: 1 },
  // Over the band's flow: as tall as the rows at rest, as tall as the screen allows once the band is raised.
  list: { position: "absolute", top: 0, left: 0, right: 0 },
  foot: { minHeight: ROW_HEIGHT, alignItems: "center", justifyContent: "center" },
  // A day's header in the raised list: its label and its total, quiet, on the row's top line.
  day: {
    height: DAY_HEAD,
    flexDirection: "row",
    alignItems: "flex-end",
    gap: SPACE.sm,
    paddingBottom: SPACE.xs + 2,
  },
});
