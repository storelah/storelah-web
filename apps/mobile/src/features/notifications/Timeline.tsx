// Notifications as reminders (the Templates board's v88 `notifications()`, rounds 54 to 63 and 65 to 67): "Today |
// Coming up" held under the large title, then one timeline; a month row stands where the month changes. Today is Home's
// reminders (./useReminders.ts), Coming up the next two weeks. Reminders only: the capture log no longer has a screen
// here.
//
// The date rail (board v110, rounds 81 and 83, after the founder's reference: "its way cleaner"): each date is its
// weekday ("Mon", grey) over its number (bold) beside its cards; the day in focus (today on Today, the picked day on
// Coming up) sits on a tile of the ink with both in the page's colour, no circle and no blue. A 1 pt line runs down the
// rail from 8 under a date to 8 over the next one; where it stops (the last date, or before a month row) it ends on a
// small dot. A date with nothing on it draws neither.
//
// A card opens what it's about: a to-do its preview (the drawer over the list in its app's look once its app is read;
// its record sheet when the table keeps no drawer or the app does not load), a Coming up commitment its preview (board
// v111 `SHEETS["n-commit"]`, features/record/CommitmentPreview.tsx), a money figure (and Today's commitment, which
// comes from Home's line with no row to read) its app's page. It swipes left, or is held, to show
// Later and Done (./SwipeRow.tsx): every Today card has both, a Coming up to-do Done only (Later hides an item from
// Home's feed, which a future to-do isn't in), a commitment neither (it changes through Settings).
//
// The tab: Home's line always lands on Today (useNotificationsDay.showToday), at the top; otherwise the last tab stays.
// Pick a day (app/pick-day.tsx) goes to Today for today, else to Coming up with that day's weekday just under the held
// switch and in the focus. A pick is this visit's: it clears as the tab is left.
//
// Scrolling (board v103 `.n-seg`, `n-tab`, `n-app`): the switch is held under the bar once the large title has
// collapsed (./HeldUnderBar.tsx), and tapping a tab or an app shows its list from the top, the large title out, as the
// board's `view.scrollTop = 0`: the list changes in place, never at some middle of the new list. iOS rests the list
// below the large title (its inset, the offset the list first reports); "the top" is there, not at 0, where the switch
// and the filter would sit under the bar.
//
// Board v103 (rounds 75b to 79): a quiet app filter under the switch ("All", then each app that sends reminders; ./
// AppFilter.tsx) narrows both tabs and Pick a day's dots, as a view only (Home's line still counts every reminder; it
// lands on All). A still grid of hairlines stands behind the title, fading out by the switch (./TitleGrid.tsx). Nothing
// to show is the one empty state: "No reminders today"; "Nothing coming up" and a picked day's "Nothing on Tue 2 Dec",
// each with "Add a to-do" opening the to-do app's add drawer over the list (the day set) while there is one.
import { useQueryClient } from "@tanstack/react-query";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import {
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { remindWords, REMIND_CHOICES } from "@storelah/shared/notify/up-next";
import {
  byApp,
  nothingOn,
  reminderDays,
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

import { homeEntries } from "@/features/home/today";
import { listsTodos, useTickDue } from "@/features/home/up-next";
import { FlowToast, useFlowToast } from "@/features/numbers/FlowToast";
import { CommitmentPreview, type CommitmentApp } from "@/features/record/CommitmentPreview";
import { EntryDrawer } from "@/features/record/RowDrawer";
import { appBundleQuery, useAppBundle, useApps } from "@/lib/api/queries/apps";
import { LINKS } from "@/lib/links";
import { Segmented } from "@/renderer/blocks/Segmented";
import { useNotificationsDay } from "@/store/notifications-day";
import { useUpNextHidden } from "@/store/up-next";
import { APP_BADGE } from "@/ui/AppBadge";
import { Banner } from "@/ui/Banner";
import { EmptyState } from "@/ui/EmptyState";
import { haptic } from "@/ui/haptics";
import type { WindowRect } from "@/ui/Menu";
import { PortalScope } from "@/ui/Portal";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import {
  COLORS,
  FONTS,
  LookProvider,
  lookOf,
  TIMELINE_RAIL,
  useInk,
  useSchemed,
  useShelfInk,
  useTheme,
} from "@/ui/tokens";
import { useUndo } from "@/ui/UndoRing";

import { AppFilter } from "./AppFilter";
import { HeldTop, HeldUnderBar, useBarFoot } from "./HeldUnderBar";
import { ReminderCard } from "./ReminderCard";
import { anchorOf, RemindMenu } from "./RemindMenu";
import { SwipeRow, type SwipeAction } from "./SwipeRow";
import { TitleGrid } from "./TitleGrid";
import { useReminders } from "./useReminders";

type App = ResponseOf<"apps">["apps"][number];
/** A to-do whose preview opens in its table's drawer: its app, table and entry. */
type Preview = { slug: string; table: string; id: string };
/** A to-do being added from an empty state: the app, its list, and the day set on it. */
type Adding = { slug: string; table: string; preset?: Readonly<Record<string, string>> };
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
};

/** The switch (`.n-seg`): 14 above it, 9 under it, on the page's own ground so cards pass under it. */
const SWITCH = { top: 14, bottom: 9 };

/** Later's and Done's fills (founder, 30 Nov): the brand's blue and the ink, white words. */
const LATER_FILL = COLORS.brand;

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
  const days = useMemo(() => reminderDays(todayCards ?? [], up ?? [], today), [todayCards, up, today]);

  const [tab, setTab] = useState<ReminderTab>("today");
  const picked = useNotificationsDay((s) => s.picked);
  const pickSeq = useNotificationsDay((s) => s.seq);
  const todaySeq = useNotificationsDay((s) => s.todaySeq);
  const offer = useNotificationsDay((s) => s.offer);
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
  useEffect(() => {
    offer(days, today);
  }, [days, today, offer]);

  const cards = tab === "today" ? todayCards : up;
  const items = useMemo(
    () => (cards && today ? timelineGroups(cards, { today, tab, picked: tab === "up" ? picked : null }) : null),
    [cards, today, tab, picked],
  );

  // A day picked leaves with the visit: next time Notifications opens as it was, with no empty day in its list. (The
  // day sheet opening blurs it before the pick, so the pick it brings back stays.)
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

  // ---- Scrolling: Home's line, a tab and an app to the top, a pick to its group --------------------------------------
  const scroll = useRef<ScrollView>(null);
  const bodyY = useRef(0);
  const groupY = useRef<Record<string, number>>({});
  // Where the list rests at its top (iOS: below the large title, the inset it reports first; Android: 0, its bar is
  // above it) and where it is now.
  const rest = useRef<number | null>(Platform.OS === "ios" ? null : 0);
  const at = useRef<number | null>(null);
  // A jump to the top made while the bar is folded can land pulled past it, as the bar unfolds (iOS moves the list by
  // the large title's height): with no finger on the list, it is set back at its top, at most twice per jump.
  const settle = useRef(0);
  const finger = useRef(false);
  const barFoot = useBarFoot();
  const switchH = useRef(0);
  /**
   * Back to the top, the large title out: gliding when the list had moved no further than the title's fold and the
   * switch (and not under Reduce Motion), at once from further down. Nothing when the list is there, or never moved.
   */
  const toTop = useCallback(
    (glide: boolean) => {
      const top = rest.current;
      const now = at.current;
      if (top === null || now === null || Math.abs(now - top) < 1) return;
      const fold = Math.max(0, -top - barFoot);
      const near = now - top <= fold + switchH.current;
      scroll.current?.scrollTo({ y: top, animated: glide && near && !reduced });
      at.current = top;
      settle.current = 2;
    },
    [barFoot, reduced],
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
    // Its date just under the held switch, never above the list's top.
    const under = barFoot + switchH.current + TIMELINE.pickedGap;
    const to = Math.max(rest.current ?? 0, bodyY.current + y - under);
    scroll.current?.scrollTo({ y: to, animated: !reduced });
    at.current = to;
  }, [picked, pickSeq, items, today, tab, laidOut, reduced, barFoot, toTop]);
  const onGroupLayout = useCallback((day: string, e: LayoutChangeEvent) => {
    groupY.current[day] = e.nativeEvent.layout.y;
    setLaidOut((n) => n + 1);
  }, []);

  // ---- Later and Done ------------------------------------------------------------------------------------------------
  const say = useFlowToast((s) => s.say);
  const offerUndo = useUndo((s) => s.offerUndo);
  const hide = useUpNextHidden((s) => s.hide);
  const clearToday = useUpNextHidden((s) => s.clearToday);
  const unhide = useUpNextHidden((s) => s.unhide);
  const tickDue = useTickDue();
  const [menu, setMenu] = useState<{ key: string; anchor: WindowRect | null } | null>(null);
  const later = useCallback(
    (key: string, label: string, minutes: number) => {
      haptic.selection();
      setRevealed(null);
      setMenu(null);
      hide(key, minutes);
      offerUndo(remindWords(label), () => unhide(key));
    },
    [hide, unhide, offerUndo],
  );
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
  const openMenu = useCallback((key: string, at: View | null) => {
    setMenu({ key, anchor: null });
    anchorOf(at, (anchor) => setMenu((m) => (m && m.key === key ? { ...m, anchor } : m)));
  }, []);

  // ---- Opening a card ------------------------------------------------------------------------------------------------
  const [preview, setPreview] = useState<Preview | null>(null);
  const [commitment, setCommitment] = useState<{ app: CommitmentApp; id: string; name: string } | null>(null);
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
      if (card.commitment) {
        const app = { slug: card.appSlug, name: card.appName, templateSlug: card.templateSlug };
        setCommitment({ app, id: card.commitment, name: card.title });
        return;
      }
      const app = apps?.find((a: App) => a.slug === card.appSlug);
      const table = card.tick && app?.collections.find((c) => c.id === card.tick?.collectionId)?.key;
      if (card.kind !== "todo" || !card.tick || !app || !table) {
        // Its back comes back here, to this tab where it was left, not to Home (AppPage `openedFrom`).
        router.push(LINKS.appFromNotifications(card.appSlug));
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

  // ---- Add a to-do (the empty states' action) ------------------------------------------------------------------------
  // The app that keeps lists of to-dos, as Home's poster adds to it: its first list, the day set when one is given.
  const lister = useMemo(() => apps?.find(listsTodos), [apps]);
  const [adding, setAdding] = useState<Adding | null>(null);
  const addingBundle = useAppBundle(adding?.slug ?? "");
  const addTodo = useMemo(() => {
    if (!lister) return undefined;
    const table = homeEntries({ app: lister })?.table ?? lister.collections[0]?.key;
    const col = lister.collections.find((c) => c.key === table);
    if (!table || !col) return undefined;
    const dateField = col.fields.find((f) => f.type === "date")?.key;
    return (day?: string) => {
      haptic.selection();
      const want: Adding = { slug: lister.slug, table, preset: day && dateField ? { [dateField]: day } : undefined };
      // The drawer draws from the app's tables: it opens once the app's bundle is here, else says why it can't.
      void client.ensureQueryData(appBundleQuery(want.slug)).then(
        () => setAdding(want),
        () => say("To-do did not load. Check your connection, then try again."),
      );
    };
  }, [lister, client, say]);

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

  const actionsOf = (card: Card): SwipeAction[] => {
    const laterAction: SwipeAction = {
      key: "later",
      label: "Later",
      fill: LATER_FILL,
      ink: COLORS.accentInk,
      onPress: (at) => openMenu(card.key, at),
    };
    const doneAction: SwipeAction = {
      key: "done",
      label: "Done",
      fill: shelf.ink,
      ink: shelf.page,
      onPress: () => done(card),
    };
    if (tab === "today") return [laterAction, doneAction];
    return card.kind === "todo" && card.tick ? [doneAction] : [];
  };
  const a11yOf = (card: Card, actions: SwipeAction[]) =>
    actions.map((a) =>
      a.key === "later"
        ? {
            name: "later",
            label: "Later",
            onAction: () => later(card.key, REMIND_CHOICES[2].label, REMIND_CHOICES[2].minutes),
          }
        : { name: "done", label: "Done", onAction: () => done(card) },
    );

  const renderCard = (card: Card) => {
    const actions = actionsOf(card);
    return (
      <SwipeRow
        key={card.key}
        actions={actions}
        revealed={revealed === card.key}
        reduced={reduced}
        onReveal={(on) => {
          if (on) haptic.selection();
          setRevealed(on ? card.key : null);
        }}
        testID={`reminder-swipe-${card.key}`}
      >
        <ReminderCard card={card} today={today} onPress={open} actions={a11yOf(card, actions)} />
      </SwipeRow>
    );
  };

  const body =
    failed && !items ? null : !items ? (
      <Bones />
    ) : items.length === 0 ? (
      tab === "today" ? (
        <EmptyState title={TIMELINE_EMPTY.today} testID="notifications-empty" />
      ) : (
        <EmptyState
          title={TIMELINE_EMPTY.up}
          action={addTodo ? { label: TIMELINE_EMPTY.add, onPress: () => addTodo() } : undefined}
          testID="notifications-empty"
        />
      )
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
            first={i === 0}
            afterMonth={items[i - 1]?.kind === "month"}
            joined={items[i + 1]?.kind === "date"}
            onLayout={onGroupLayout}
            onAdd={addTodo && item.day >= today ? () => addTodo(item.day) : undefined}
          >
            {item.cards.map(renderCard)}
          </DateGroup>
        ),
      )
    );

  // The grid behind the title stands on the switch's strip and reaches past the screen's top. Measuring the gap
  // instead read the switch before the large title's inset had moved it down: a grid 16 pt tall.
  const gridHeight = useWindowDimensions().height;

  return (
    <PortalScope>
      <View style={styles.root}>
        <HeldTop.Provider value={barFoot}>
          <ScrollView
            ref={scroll}
            stickyHeaderIndices={[1]}
            StickyHeaderComponent={HeldUnderBar}
            contentInsetAdjustmentBehavior="automatic"
            // The top is above 0 on iOS (the large title's inset): a scroll there must not be cut to 0.
            scrollToOverflowEnabled
            contentContainerStyle={{ paddingBottom: bottomInset }}
            scrollIndicatorInsets={{ bottom: bottomInset }}
            scrollEventThrottle={16}
            onScroll={(e) => {
              const y = e.nativeEvent.contentOffset.y;
              // The first report is the list at rest at its top (iOS sets the large title's inset as it lays out).
              if (rest.current === null) rest.current = y;
              at.current = y;
              if (settle.current > 0 && !finger.current && rest.current !== null && y < rest.current - 1) {
                settle.current -= 1;
                scroll.current?.scrollTo({ y: rest.current, animated: false });
              }
            }}
            onScrollBeginDrag={(e) => {
              if (rest.current === null) rest.current = e.nativeEvent.contentOffset.y;
              finger.current = true;
              settle.current = 0;
              setRevealed(null);
            }}
            onScrollEndDrag={() => {
              finger.current = false;
            }}
            refreshControl={
              <RefreshControl refreshing={pulling} onRefresh={() => void onRefresh()} tintColor={ink.ink3} />
            }
            testID="notifications-screen"
          >
            <View style={styles.top}>
              {/* In the list, not before it: the native large title follows only a scroll view that is its screen's
                first view, and it scrolls away with the title, as the board's page does. */}
              <TitleGrid height={gridHeight} />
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
              style={styles.body}
              onLayout={(e) => {
                bodyY.current = e.nativeEvent.layout.y;
              }}
            >
              {filters.length > 1 ? <AppFilter options={filters} value={shownApp} onChange={pickApp} /> : null}
              {body}
            </View>
          </ScrollView>
        </HeldTop.Provider>
      </View>
      {menu ? (
        <RemindMenu
          anchor={menu.anchor}
          onPick={(label, minutes) => later(menu.key, label, minutes)}
          onClose={() => setMenu(null)}
        />
      ) : null}
      <FlowToast />
      {adding && addingBundle.data ? (
        <LookProvider look={lookOf(addingBundle.data.app.templateSlug)}>
          <EntryDrawer
            bundle={addingBundle.data}
            table={adding.table}
            target={{ kind: "add", preset: adding.preset }}
            onClose={() => setAdding(null)}
          />
        </LookProvider>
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
    </PortalScope>
  );
}

/**
 * A date's group: its date on the rail beside its cards, the line under the date to the group's foot, on past it to the
 * next date when one follows (`joined`), else ending on its dot.
 */
function DateGroup({
  group,
  first,
  afterMonth,
  joined,
  onLayout,
  onAdd,
  children,
}: {
  group: TimelineDate;
  first: boolean;
  afterMonth: boolean;
  /** The next item is a date, not a month row or the list's end: the line runs on to 8 over its tile. */
  joined: boolean;
  onLayout: (day: string, e: LayoutChangeEvent) => void;
  /** A picked day with nothing on it, today or later: "Add a to-do" with that day set. */
  onAdd?: () => void;
  children: ReactElement[];
}) {
  const shelf = useShelfInk();
  const rail = useSchemed(TIMELINE_RAIL);
  const { ink } = useTheme();
  const empty = group.cards.length === 0;
  const words = group.focus ? shelf.page : null;
  return (
    <View
      style={[styles.group, { marginTop: first ? TIMELINE.firstDate : afterMonth ? 0 : TIMELINE.groupGap }]}
      accessibilityRole="none"
      accessibilityLabel={empty ? nothingOn(group.day) : group.label}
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
          style={[styles.date, group.focus ? { backgroundColor: shelf.ink } : null]}
          testID={group.focus ? "notifications-focus" : `notifications-date-${group.day}`}
        >
          <Text style={[styles.weekday, { color: words ?? shelf.ink3 }]} numberOfLines={1}>
            {group.weekday}
          </Text>
          <Text tabular style={[styles.num, { color: words ?? shelf.ink }]} numberOfLines={1}>
            {String(group.num)}
          </Text>
        </View>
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
      <View style={styles.cards}>
        {empty ? (
          <EmptyState
            title={nothingOn(group.day)}
            action={onAdd ? { label: TIMELINE_EMPTY.add, onPress: onAdd } : undefined}
            place="timeline"
            testID={`notifications-none-${group.day}`}
          />
        ) : (
          children
        )}
      </View>
    </View>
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
  switch: { paddingHorizontal: TIMELINE.gutter, paddingTop: SWITCH.top, paddingBottom: SWITCH.bottom },
  body: { paddingHorizontal: TIMELINE.gutter },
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
  // `.n-node`: the weekday over the number, left-aligned in itself, 6 by 8 in; in focus, on a tile of the ink.
  date: {
    paddingVertical: TIMELINE.datePadV,
    paddingHorizontal: TIMELINE.datePadH,
    borderRadius: TIMELINE.dateRadius,
    borderCurve: "continuous",
    alignItems: "flex-start",
  },
  // `.n-mon`: Medium 13/16.
  weekday: { fontFamily: FONTS.medium, fontSize: 13, lineHeight: 16 },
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
  bone: { borderRadius: 16, borderCurve: "continuous", padding: 16, gap: 8 },
});
