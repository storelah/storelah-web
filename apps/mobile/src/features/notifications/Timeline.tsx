// Notifications as reminders (the Templates board's v88 `notifications()`, rounds 54 to 63 and 65 to 67): its title,
// then "Today | Coming up" held at the page's top as the list scrolls, then one timeline; a month row stands where the
// month changes. Today is Home's reminders (./useReminders.ts), Coming up the next two weeks. Reminders only: the
// capture log no longer has a screen here.
//
// The date rail (board v110, rounds 81 and 83, after the founder's reference: "its way cleaner"): each date is its
// weekday ("Mon", grey) over its number (bold) beside its cards; the day in focus (today on Today, the picked day on
// Coming up) sits on a white tile lifted by a soft shadow, in dark mode too, today's weekday in red over its number in
// ink (board v112 round 87, after Apple Calendar's icon), no circle and no blue. A 1 pt line runs down the rail from 8
// under a date to 8 over the next one; where it stops (the last date, or before a month row) it ends on a small dot. A
// date with nothing on it draws neither.
//
// A card opens what it's about, in place (round 93: a tap never leaves the page; going to the app is the preview's
// Expand): a to-do its preview (the drawer over the list in its app's look once its app is read; its record sheet when
// the table keeps no drawer or the app does not load), a Coming up commitment its preview (board v111
// `SHEETS["n-commit"]`, features/record/CommitmentPreview.tsx), a money figure (and Today's commitment, which comes from
// Home's line with no row to read) a small preview of its words (board `SHEETS["n-stat"]`,
// features/record/StatusPreview.tsx). It swipes left to one Done (./SwipeRow.tsx, round 88):
// every Today card and a Coming up to-do, not a commitment (it changes through Settings); done, the undo ring offers to
// take it back (features/shell/UndoRing.tsx).
//
// The tab: Home's line always lands on Today (useNotificationsDay.showToday), at the top; otherwise the last tab stays.
// Pick a day (the calendar beside the title) opens the month popup (ui/DatePopup.tsx); a day picked goes to Today for
// today, else to Coming up with that day's weekday just under the held switch and in the focus. A pick is this visit's:
// it clears as the tab is left, or on the small × under its date (round 93, "Clear the day").
//
// The title (board v120 round 93 `.n-top`): "Notifications" in the page, 700 28/34 as an app page's name, left, with
// Pick a day level with its middle; it scrolls away with the page. No native large title: it collapsed to a centred
// title in the system's type, and its inset let a pick scroll the list past its end and stay there ("stuck").
//
// Scrolling (board v103 `.n-seg`, `n-tab`, `n-app`): the switch is held at the page's top, under the status bar, once
// the title has scrolled away (./HeldUnderBar.tsx), and tapping a tab or an app shows its list from the top, as the
// board's `view.scrollTop = 0`: the list changes in place, never at some middle of the new list.
//
// Board v103 (rounds 75b to 79): a quiet app filter under the switch ("All", then each app that sends reminders; ./
// AppFilter.tsx) narrows both tabs and Pick a day's heatmap, as a view only (Home's line still counts every reminder;
// it lands on All). The page is the plain background (round 97: "remove the bg lines, plain bg"). Nothing to show is the one empty state, with nothing to add (round 88: the mic adds): "No reminders today" or "Nothing coming
// up" in the middle of the room between the filter and the dock (round 87). A picked day with nothing on it says "No
// reminders" level with its date, no art (round 93).
import { useQueryClient } from "@tanstack/react-query";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { RefreshControl, ScrollView, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { dayKey } from "@storelah/shared/logs/days";
import {
  byApp,
  reminderCounts,
  TIMELINE_ALL,
  TIMELINE_EMPTY,
  TIMELINE_TABS,
  timelineFilters,
  timelineGroups,
  type ReminderCard as Card,
  type ReminderTab,
  type TimelineDate,
} from "@storelah/shared/notify/timeline";
import { tableDataOf } from "@storelah/shared/templates/data-view";

import { useTickDue } from "@/features/home/up-next";
import { FlowToast } from "@/features/numbers/FlowToast";
import { CommitmentPreview, type CommitmentApp } from "@/features/record/CommitmentPreview";
import { EntryDrawer } from "@/features/record/RowDrawer";
import { StatusPreview } from "@/features/record/StatusPreview";
import { useFloatingTabBarHeight } from "@/features/shell/FloatingTabBar";
import { PAGE_TITLE, PickDayButton } from "@/features/shell/headers";
import { useUndo } from "@/features/shell/UndoRing";
import { appBundleQuery, useAppBundle, useApps } from "@/lib/api/queries/apps";
import { LINKS } from "@/lib/links";
import { Segmented } from "@/renderer/blocks/Segmented";
import { useNotificationsDay } from "@/store/notifications-day";
import { useUpNextHidden } from "@/store/up-next";
import { APP_BADGE } from "@/ui/AppBadge";
import { Banner } from "@/ui/Banner";
import { DatePopup } from "@/ui/DatePopup";
import { EmptyState } from "@/ui/EmptyState";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/Icon";
import { PortalScope } from "@/ui/Portal";
import { PressableScale } from "@/ui/Pressable";
import { useFindRise } from "@/ui/RowIn";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import {
  FONTS,
  LookProvider,
  lookOf,
  TIMELINE_FOCUS,
  TIMELINE_RAIL,
  useInk,
  useSchemed,
  useShelfInk,
  useTheme,
} from "@/ui/tokens";

import { AppFilter } from "./AppFilter";
import { HeldUnderBar } from "./HeldUnderBar";
import { ReminderCard } from "./ReminderCard";
import { SwipeRow } from "./SwipeRow";
import { useReminders } from "./useReminders";

type App = ResponseOf<"apps">["apps"][number];
/** A to-do whose preview opens in its table's drawer: its app, table and entry. */
type Preview = { slug: string; table: string; id: string };
const NO_APPS: App[] = [];

/**
 * The timeline's measures (`.n61l`, board v110 round 81): 20 pt gutters; the date rail 44 wide, 14 to the cards; a date
 * 6 by 8 in, its tile's corners 10; the line 1 wide down the rail's middle, 8 clear of the date above and of the next
 * date's tile below, its end dot 5 across (round 83); 24 between groups and around a month row; cards 8 apart. The
 * first date stands 34 under the switch, a first month row 14 (the switch's own 9 under it counted in). A picked day's
 * date comes to rest 4 under the held switch.
 */
export const TIMELINE = {
  gutter: 20,
  rail: 44,
  railGap: 14,
  datePadV: 6,
  datePadH: 8,
  dateRadius: 10,
  line: 1,
  lineClear: 8,
  end: 5,
  groupGap: 24,
  monthGap: 24,
  cardGap: 8,
  firstDate: 34 - 9,
  firstMonth: 14 - 9,
  /** How far under the held switch's foot a picked day's date comes to rest. */
  pickedGap: 4,
  /** A date's tile: its two lines and padding (13/16 + 20/24 + 6 + 6), what "No reminders" stands level with. */
  tile: 52,
  /** The × under a picked date (round 93 `.n-clr`): 24 across, 8 under the tile, the line 8 under it. */
  clear: 24,
};

/** The title row (`.n-top`): 44 high, 8 under the status bar (the page's 4 and its own 4). */
const TITLE = { row: 44, top: 8 };

/** The switch (`.n-seg`): 14 above it, 9 under it, on the page's own ground so cards pass under it. */
const SWITCH = { top: 14, bottom: 9 };

export function Timeline({ header, bottomInset = 0 }: { header?: ReactElement; bottomInset?: number }) {
  const router = useRouter();
  const ink = useInk();
  const shelf = useShelfInk();
  const reduced = useReducedMotion();
  const { day: today, today: allToday, up: allUp, failed, retry } = useReminders();
  const apps = useApps().data?.apps;

  // The app filter (a view only): both tabs and Pick a day's dots show the app picked. Home's line lands on All.
  const filters = useMemo(() => timelineFilters(apps ?? NO_APPS), [apps]);
  const [onlyApp, setOnlyApp] = useState<string>(TIMELINE_ALL);
  const shownApp = filters.some(({ value }) => value === onlyApp) ? onlyApp : TIMELINE_ALL;
  const todayCards = useMemo(
    () => (allToday ? byApp(allToday, shownApp, filters) : null),
    [allToday, shownApp, filters],
  );
  const up = useMemo(() => (allUp ? byApp(allUp, shownApp, filters) : null), [allUp, shownApp, filters]);
  // Pick a day's heatmap: how many reminders each day holds (round 97).
  const counts = useMemo(() => reminderCounts(todayCards ?? [], up ?? [], today), [todayCards, up, today]);

  const [tab, setTab] = useState<ReminderTab>("today");
  const picked = useNotificationsDay((s) => s.picked);
  const pickSeq = useNotificationsDay((s) => s.seq);
  const todaySeq = useNotificationsDay((s) => s.todaySeq);
  // Home's line asks for Today from its top; a pick asks for its day's tab. Both are seen as the render sees them change,
  // from what the screen mounted with, so an earlier visit's ask moves nothing.
  const [seen, setSeen] = useState(() => {
    const s = useNotificationsDay.getState();
    return { todaySeq: s.todaySeq, pickSeq: s.seq };
  });
  if (todaySeq !== seen.todaySeq || pickSeq !== seen.pickSeq) {
    const next = todaySeq !== seen.todaySeq ? "today" : picked && today && picked > today ? "up" : "today";
    if (todaySeq !== seen.todaySeq && onlyApp !== TIMELINE_ALL) setOnlyApp(TIMELINE_ALL);
    setSeen({ todaySeq, pickSeq });
    if (next !== tab) setTab(next);
  }

  const cards = tab === "today" ? todayCards : up;
  const items = useMemo(
    () => (cards && today ? timelineGroups(cards, { today, tab, picked: tab === "up" ? picked : null }) : null),
    [cards, today, tab, picked],
  );

  // A day picked leaves with the visit: next time Notifications opens as it was, with no empty day in its list.
  const [revealed, setRevealed] = useState<string | null>(null);
  useFocusEffect(
    useCallback(
      () => () => {
        useNotificationsDay.getState().clear();
        setRevealed(null);
      },
      [],
    ),
  );

  // ---- Pick a day: the month popup, from the first month with a reminder to the last, today's included -----------------
  const [picking, setPicking] = useState(false);
  // Before the reminders are read: this month, by the phone's clock.
  const now = today || dayKey(new Date());
  const reach = useMemo(() => [...Object.keys(counts), now].sort(), [counts, now]);
  const onPickDay = useCallback((day: string) => {
    setPicking(false);
    useNotificationsDay.getState().pick(day);
  }, []);

  // ---- Scrolling: Home's line, a tab and an app to the top, a pick to its group --------------------------------------
  const scroll = useRef<ScrollView>(null);
  const bodyY = useRef(0);
  const groupY = useRef<Record<string, number>>({});
  const at = useRef(0);
  const titleH = useRef(0);
  const switchH = useRef(0);
  /**
   * Back to the top: gliding when the list had moved no further than the title and the switch (and not under Reduce
   * Motion), at once from further down. Nothing when the list is there.
   */
  const toTop = useCallback(
    (glide: boolean) => {
      if (at.current < 1) return;
      const near = at.current <= titleH.current + switchH.current;
      scroll.current?.scrollTo({ y: 0, animated: glide && near && !reduced });
      at.current = 0;
    },
    [reduced],
  );
  // Home's line asks while Notifications is still behind Home: the list goes to its top once it is in front again, a
  // frame after, as a scroll made while the tab is away comes back pulled past the top.
  const topped = useRef(seen.todaySeq);
  const wantTop = useRef(false);
  useEffect(() => {
    if (topped.current === todaySeq) return;
    topped.current = todaySeq;
    wantTop.current = true;
  }, [todaySeq]);
  useFocusEffect(
    useCallback(() => {
      if (!wantTop.current) return;
      wantTop.current = false;
      const frame = requestAnimationFrame(() => toTop(false));
      return () => cancelAnimationFrame(frame);
    }, [toTop]),
  );
  const jumped = useRef(seen.pickSeq);
  const [laidOut, setLaidOut] = useState(0);
  useEffect(() => {
    if (!picked || jumped.current === pickSeq || !items) return;
    if (picked <= today) {
      jumped.current = pickSeq;
      toTop(true);
      return;
    }
    const y = groupY.current[picked];
    if (tab !== "up" || y === undefined) return;
    jumped.current = pickSeq;
    // Its date just under the held switch, never above the list's top; a short list stops at its end (the scroll
    // view holds an offset to its content).
    const to = Math.max(0, bodyY.current + y - switchH.current - TIMELINE.pickedGap);
    scroll.current?.scrollTo({ y: to, animated: !reduced });
    at.current = to;
  }, [picked, pickSeq, items, today, tab, laidOut, reduced, toTop]);
  const onGroupLayout = useCallback((day: string, e: LayoutChangeEvent) => {
    groupY.current[day] = e.nativeEvent.layout.y;
    setLaidOut((n) => n + 1);
  }, []);

  // ---- Done --------------------------------------------------------------------------------------------------------
  const offerUndo = useUndo((s) => s.offerUndo);
  const clearToday = useUpNextHidden((s) => s.clearToday);
  const unhide = useUpNextHidden((s) => s.unhide);
  const tickDue = useTickDue();
  const done = useCallback(
    (card: Card) => {
      haptic.selection();
      setRevealed(null);
      if (card.tick) {
        tickDue(card.tick, "Done");
        return;
      }
      clearToday(card.key);
      offerUndo("Done", () => unhide(card.key));
    },
    [tickDue, clearToday, unhide, offerUndo],
  );

  // ---- Opening a card ------------------------------------------------------------------------------------------------
  const [preview, setPreview] = useState<Preview | null>(null);
  const [commitment, setCommitment] = useState<{ app: CommitmentApp; id: string; name: string } | null>(null);
  const [status, setStatus] = useState<Card | null>(null);
  const bundle = useAppBundle(preview?.slug ?? "");
  const client = useQueryClient();
  // The to-do last tapped, while its app's bundle is read: a later tap takes over from it.
  const asked = useRef<Preview | null>(null);
  const open = useCallback(
    (card: Card) => {
      // A card showing its actions takes the tap back first.
      if (revealed) {
        setRevealed(null);
        return;
      }
      asked.current = null;
      const app = apps?.find((a: App) => a.slug === card.appSlug);
      if (card.commitment) {
        const of = { slug: card.appSlug, name: card.appName, templateSlug: card.templateSlug, config: app?.config };
        setCommitment({ app: of, id: card.commitment, name: card.title });
        return;
      }
      const table = card.tick && app?.collections.find((c) => c.id === card.tick?.collectionId)?.key;
      if (card.kind !== "todo" || !card.tick || !app || !table) {
        setStatus(card);
        return;
      }
      const want: Preview = { slug: app.slug, table, id: card.tick.recordId };
      if (!tableDataOf(app.config)[table]) {
        router.push(LINKS.record(want.slug, want.table, want.id));
        return;
      }
      // The preview opens once the app's bundle is here (the phone's own, else read now), as Home's Recently added
      // opens its rows. The app not loading opens the entry's own sheet instead, and no preview is left to come up
      // over Notifications when that sheet's own read of the same app lands.
      asked.current = want;
      void client.ensureQueryData(appBundleQuery(want.slug)).then(
        () => {
          if (asked.current === want) setPreview(want);
        },
        () => {
          if (asked.current !== want) return;
          asked.current = null;
          router.push(LINKS.record(want.slug, want.table, want.id));
        },
      );
    },
    [revealed, apps, client, router],
  );

  // ---- Nothing to show (board v112 round 87) ------------------------------------------------------------------------
  // The empty state stands in the middle of the room between the filter and the dock, not the list's foot: the list is
  // its frame's height less the dock.
  const dock = useFloatingTabBarHeight();
  const [frame, setFrame] = useState(0);
  const alone = !!items && items.length === 0;

  // Round 93: the × under a picked date clears the pick in one step.
  const clearPick = useCallback(() => {
    haptic.selection();
    useNotificationsDay.getState().clear();
  }, []);

  const pickApp = (value: string) => {
    if (value === shownApp) return;
    haptic.selection();
    setRevealed(null);
    toTop(true);
    setOnlyApp(value);
  };

  const [pulling, setPulling] = useState(false);
  const onRefresh = useCallback(async () => {
    setPulling(true);
    try {
      await retry();
    } finally {
      setPulling(false);
    }
  }, [retry]);

  // Done (the ink, the page's colour for words) on every Today card and a Coming up to-do; VoiceOver's action too.
  const renderCard = (card: Card) => {
    const can = tab === "today" || (card.kind === "todo" && !!card.tick);
    return (
      <SwipeRow
        key={card.key}
        done={can ? { fill: shelf.ink, ink: shelf.page, onDone: () => done(card) } : undefined}
        revealed={revealed === card.key}
        reduced={reduced}
        onReveal={(on) => setRevealed((r) => (on ? card.key : r === card.key ? null : r))}
        gap={TIMELINE.cardGap}
        testID={`reminder-swipe-${card.key}`}
      >
        <ReminderCard
          card={card}
          today={today}
          onPress={open}
          actions={can ? [{ name: "done", label: "Done", onAction: () => done(card) }] : []}
        />
      </SwipeRow>
    );
  };

  const body =
    failed && !items ? null : !items ? (
      <Bones />
    ) : items.length === 0 ? (
      <EmptyState title={TIMELINE_EMPTY[tab]} place="alone" testID="notifications-empty" />
    ) : (
      items.map((item, i) =>
        item.kind === "month" ? (
          <Text
            key={item.key}
            accessibilityRole="header"
            style={[styles.month, { color: shelf.ink2 }, i === 0 ? { marginTop: TIMELINE.firstMonth } : null]}
            testID={`notifications-${item.key}`}
          >
            {item.label}
          </Text>
        ) : (
          <DateGroup
            key={item.key}
            group={item}
            now={item.day === today}
            first={i === 0}
            afterMonth={items[i - 1]?.kind === "month"}
            joined={items[i + 1]?.kind === "date"}
            onLayout={onGroupLayout}
            onClear={tab === "up" && item.focus ? clearPick : undefined}
            found={picked && item.focus ? pickSeq : null}
          >
            {item.cards.map(renderCard)}
          </DateGroup>
        ),
      )
    );

  const { top: statusBar } = useSafeAreaInsets();

  return (
    <PortalScope>
      {/* The list starts under the status bar, on the page: what scrolls away goes under the bar's foot, where the
          switch is held, and the pull to refresh shows there. */}
      <View style={[styles.root, { paddingTop: statusBar }]}>
        <ScrollView
          ref={scroll}
          stickyHeaderIndices={[1]}
          StickyHeaderComponent={HeldUnderBar}
          contentInsetAdjustmentBehavior="never"
          contentContainerStyle={alone ? { minHeight: Math.max(0, frame - dock) } : { paddingBottom: bottomInset }}
          scrollIndicatorInsets={{ bottom: bottomInset }}
          scrollEventThrottle={16}
          onLayout={(e) => setFrame(e.nativeEvent.layout.height)}
          onScroll={(e) => {
            at.current = e.nativeEvent.contentOffset.y;
          }}
          onScrollBeginDrag={() => setRevealed(null)}
          // No tint (round 93): the system's spinner keeps its haptic (RN #43388), as on every page.
          refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void onRefresh()} />}
          testID="notifications-screen"
        >
          <View style={styles.top}>
            <View
              style={styles.title}
              onLayout={(e) => {
                titleH.current = e.nativeEvent.layout.height;
              }}
              testID="notifications-title"
            >
              <Text style={[styles.titleWords, { color: ink.ink }]} accessibilityRole="header" numberOfLines={1}>
                Notifications
              </Text>
              <PickDayButton onPress={() => setPicking(true)} />
            </View>
            {header}
            {failed ? (
              <Banner
                tone="bad"
                title="Notifications did not load"
                message="Check your connection, then try again."
                action={{ label: "Try Again", onPress: () => void retry() }}
                testID="notifications-error"
              />
            ) : null}
          </View>
          <View
            style={[styles.switch, { backgroundColor: ink.bg }]}
            onLayout={(e) => {
              switchH.current = e.nativeEvent.layout.height;
            }}
            testID="notifications-switch"
          >
            <Segmented
              large
              options={TIMELINE_TABS}
              value={tab}
              onChange={(t) => {
                setRevealed(null);
                toTop(true);
                setTab(t);
              }}
              testID="notifications-tabs"
            />
          </View>
          <View
            style={[styles.body, alone ? styles.grow : null]}
            onLayout={(e) => {
              bodyY.current = e.nativeEvent.layout.y;
            }}
            testID="notifications-body"
          >
            {filters.length > 1 ? <AppFilter options={filters} value={shownApp} onChange={pickApp} /> : null}
            {body}
          </View>
        </ScrollView>
      </View>
      <FlowToast />
      {picking ? (
        <DatePopup
          value={picked && picked >= now ? picked : null}
          today={now}
          min={now}
          first={reach[0]}
          last={reach[reach.length - 1]}
          counts={counts}
          onPick={onPickDay}
          onClose={() => setPicking(false)}
          testID="pick-day"
        />
      ) : null}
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
      {commitment ? (
        <CommitmentPreview
          app={commitment.app}
          id={commitment.id}
          name={commitment.name}
          onClose={() => setCommitment(null)}
        />
      ) : null}
      {status ? (
        <StatusPreview
          app={status.appName}
          templateSlug={status.templateSlug}
          title={status.title}
          figure={status.right}
          onExpand={() => {
            setStatus(null);
            // Its back comes back here, to this tab where it was left, not to Home (AppPage `openedFrom`).
            router.push(LINKS.appFromNotifications(status.appSlug));
          }}
          onClose={() => setStatus(null)}
        />
      ) : null}
    </PortalScope>
  );
}

/**
 * A date's group: its date on the rail beside its cards, the line under the date to the group's foot, on past it to the
 * next date when one follows (`joined`), else ending on its dot. A picked date (round 93, `onClear`) sits on the soft
 * grey tile with no shadow (the white tile is today's), a small round × under it clearing the pick; with nothing on it,
 * one quiet line "No reminders" level with the tile.
 */
function DateGroup({
  group,
  now,
  first,
  afterMonth,
  joined,
  onLayout,
  onClear,
  found = null,
  children,
}: {
  group: TimelineDate;
  /** Today's date: its weekday red when it's in focus. */
  now: boolean;
  first: boolean;
  afterMonth: boolean;
  /** The next item is a date, not a month row or the list's end: the line runs on to 8 over its tile. */
  joined: boolean;
  onLayout: (day: string, e: LayoutChangeEvent) => void;
  /** The picked day's: its × clears the pick. */
  onClear?: () => void;
  /** The pick that brought it into view: it rises in once for each (round 94, `poc.html` nSpotDay's r94Find). */
  found?: number | null;
  children: ReactElement[];
}) {
  const rise = useFindRise(found);
  const shelf = useShelfInk();
  const rail = useSchemed(TIMELINE_RAIL);
  const { ink } = useTheme();
  const empty = group.cards.length === 0;
  const { focus } = group;
  // Today in focus keeps its white tile (round 87); a picked later day takes the soft grey (round 93).
  const lifted = focus && now;
  return (
    <Animated.View
      style={[styles.group, { marginTop: first ? TIMELINE.firstDate : afterMonth ? 0 : TIMELINE.groupGap }, rise]}
      accessibilityRole="none"
      accessibilityLabel={empty ? `${group.label}, no reminders` : group.label}
      onLayout={(e) => onLayout(group.day, e)}
      testID={`notifications-day-${group.day}`}
    >
      <View
        style={styles.rail}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        testID={`notifications-rail-${group.day}`}
      >
        <View
          style={[styles.date, lifted ? styles.focus : focus ? { backgroundColor: shelf.surface } : null]}
          testID={focus ? "notifications-focus" : `notifications-date-${group.day}`}
        >
          <Text
            style={[
              styles.weekday,
              { color: lifted ? TIMELINE_FOCUS.today : shelf.ink3 },
              lifted ? styles.weekdayToday : null,
            ]}
            numberOfLines={1}
          >
            {group.weekday}
          </Text>
          <Text tabular style={[styles.num, { color: lifted ? TIMELINE_FOCUS.num : shelf.ink }]} numberOfLines={1}>
            {String(group.num)}
          </Text>
        </View>
        {/* Room for the × under a picked date, the line 8 under it. */}
        {onClear ? <View style={[styles.clearRoom, empty ? styles.clearFoot : null]} /> : null}
        {empty ? null : (
          <View
            style={[styles.line, { backgroundColor: ink[rail.line] }, joined ? styles.lineOn : null]}
            pointerEvents="none"
            testID={`notifications-line-${group.day}`}
          />
        )}
        {empty || joined ? null : (
          <View
            style={[styles.end, { backgroundColor: ink[rail.end] }]}
            pointerEvents="none"
            testID={`notifications-end-${group.day}`}
          />
        )}
      </View>
      {onClear ? (
        <PressableScale
          onPress={onClear}
          accessibilityRole="button"
          accessibilityLabel="Clear the day"
          fill={{ rest: shelf.surface, pressed: ink.surface2 }}
          style={styles.clear}
          testID="notifications-clear"
        >
          <Icon name="close" size={14} tone="ink2" strokeWidth={1.5} />
        </PressableScale>
      ) : null}
      <View style={styles.cards}>
        {empty ? (
          <Text style={[styles.none, { color: shelf.ink3 }]} testID={`notifications-none-${group.day}`}>
            No reminders
          </Text>
        ) : (
          children
        )}
      </View>
    </Animated.View>
  );
}

/** While the reminders are read: two date groups, each a date's two bars and two cards of bars on the card's grey. */
function Bones() {
  const shelf = useShelfInk();
  return (
    <View testID="notifications-loading">
      {[0, 1].map((g) => (
        <View key={g} style={[styles.group, { marginTop: g ? TIMELINE.groupGap : TIMELINE.firstDate }]}>
          <View style={styles.rail}>
            <View style={styles.date}>
              <Skeleton width={24} height={12} radius={4} style={styles.boneWeekday} />
              <Skeleton width={22} height={18} radius={6} style={styles.boneNum} />
            </View>
          </View>
          <View style={styles.cards}>
            {[0, 1].map((c) => (
              <View key={c} style={[styles.bone, { backgroundColor: shelf.surface }]}>
                <Skeleton width={48} height={APP_BADGE.height} radius={APP_BADGE.radius} />
                <Skeleton width="60%" height={16} radius={6} />
                <Skeleton width="40%" height={14} radius={6} />
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  top: { paddingHorizontal: TIMELINE.gutter, gap: 12 },
  // `.n-top`: the title and Pick a day on one 44 pt row, the title level with the button's middle.
  title: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    minHeight: TITLE.row,
    marginTop: TITLE.top,
  },
  titleWords: { flexShrink: 1, ...PAGE_TITLE },
  switch: { paddingHorizontal: TIMELINE.gutter, paddingTop: SWITCH.top, paddingBottom: SWITCH.bottom },
  body: { paddingHorizontal: TIMELINE.gutter },
  grow: { flexGrow: 1 },
  // `.n-month`: Medium 13/18 in ink2, 24 above and below.
  month: {
    marginTop: TIMELINE.monthGap,
    marginBottom: TIMELINE.monthGap,
    fontFamily: FONTS.medium,
    fontSize: 13,
    lineHeight: 18,
  },
  group: { flexDirection: "row", alignItems: "flex-start" },
  // The rail's column, as tall as the group, the date and the line centred in it.
  rail: { width: TIMELINE.rail, marginRight: TIMELINE.railGap, alignSelf: "stretch", alignItems: "center" },
  // `.n-node`: the weekday over the number, left-aligned in itself, 6 by 8 in; in focus, on its white tile (round 87).
  date: {
    paddingVertical: TIMELINE.datePadV,
    paddingHorizontal: TIMELINE.datePadH,
    borderRadius: TIMELINE.dateRadius,
    borderCurve: "continuous",
    alignItems: "flex-start",
  },
  focus: { backgroundColor: TIMELINE_FOCUS.tile, boxShadow: TIMELINE_FOCUS.shadow },
  // `.n-mon`: Medium 13/16; today's in focus Semibold.
  weekday: { fontFamily: FONTS.medium, fontSize: 13, lineHeight: 16 },
  weekdayToday: { fontFamily: FONTS.semibold },
  // `.n-num`: Bold 20/24, -0.3 apart.
  num: { fontFamily: FONTS.bold, fontSize: 20, lineHeight: 24, letterSpacing: -0.3 },
  // `::before`: from 8 under the date to the group's foot, following the date's height under Dynamic Type.
  line: { flex: 1, width: TIMELINE.line, marginTop: TIMELINE.lineClear },
  // `:has(+ .n-grp)::before`: on through the gap to 8 over the next date's tile.
  lineOn: { marginBottom: -(TIMELINE.groupGap - TIMELINE.lineClear) },
  // `::after` (round 83): the dot the line ends on, centred on its end.
  end: {
    position: "absolute",
    bottom: -TIMELINE.end / 2,
    left: (TIMELINE.rail - TIMELINE.end) / 2,
    width: TIMELINE.end,
    height: TIMELINE.end,
    borderRadius: TIMELINE.end / 2,
  },
  // The bones' bars in the date's lines: 12 in the weekday's 16, 18 in the number's 24.
  boneWeekday: { marginVertical: 2 },
  boneNum: { marginVertical: 3 },
  cards: { flex: 1, minWidth: 0, gap: TIMELINE.cardGap },
  // `.n-free-l`: 400 16/22 in ink3, centred on the tile's 52.
  none: {
    paddingVertical: (TIMELINE.tile - 22) / 2,
    fontFamily: FONTS.regular,
    fontSize: 16,
    lineHeight: 22,
  },
  // `.n-clr`: a 24 pt grey circle 8 under the tile, centred on the rail; its touch reaches 10 further each way.
  clear: {
    position: "absolute",
    top: TIMELINE.tile + TIMELINE.lineClear,
    left: (TIMELINE.rail - TIMELINE.clear) / 2,
    width: TIMELINE.clear,
    height: TIMELINE.clear,
    borderRadius: TIMELINE.clear / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  clearRoom: { height: TIMELINE.lineClear + TIMELINE.clear, flexShrink: 0 },
  // With no line under it, the group still ends 8 under the × (`:has(> .n-clr)` min-height 92).
  clearFoot: { marginBottom: TIMELINE.lineClear },
  bone: { borderRadius: 16, borderCurve: "continuous", padding: 16, gap: 8 },
});
