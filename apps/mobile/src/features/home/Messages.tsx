// Messages (the Templates board, round 46: wBand's `.shf-msg`, SHEETS["w-list"], "today-edit"): what needs her across
// her apps, as one pill and its sheet. The items are ./up-next.ts's. Home no longer shows the pill (v88: its reminders
// line, ./RemindersLine.tsx, opens Notifications instead); the sheet, its rows, Remind me and "Show items from" stay
// here, exported, until Notifications' cards take them over.
//
// The pill: "6 new messages" at 32 pt with a 30 pt chevron, 60 tall, in the brand's light blue; the whole pill is the
// button and opens the Messages sheet. With none left it reads "All caught up" in a quiet grey with no chevron, and
// still opens the sheet (Undo and "Show items from" live there). While the items are read, a pill-shaped block.
//
// The sheet, on the page's white: "Messages", then Undo (once there is something to undo), "…" (which opens "Show items
// from", a switch per app) and ✕. Under it each app's rows under that app's badge (ui/AppBadge, its poster's colours,
// as in Recently added), the apps in the person's order and each app's rows by urgency; 18 above a group, 6 under its
// badge, a hairline between rows but none under the badge, and no cards, fills or status lines. A row is one 52 pt line: Done's circle (20 pt,
// a 1 pt ring just visible on the white, in a 44 pt target), its title, which opens its app, and at the right its when
// or how much in the lighter grey ("Over plan so far … RM 108", "Call Mum … Due today, 8 pm"). Done fills the circle and
// clears the row a moment later, with Undo (in the sheet's header and the toast); a to-do is also ticked off in To-do.
// Later sits under the row's right end and shows only once the row is swiped left or held; it opens the reminder
// times. Each row also has Later and Done as accessibility actions. When the last row clears, the sheet says "You're
// all caught up." under the bell.
import { BlurView } from "expo-blur";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import {
  ALL_CAUGHT_UP as SHEET_DONE,
  doneAction,
  groupByApp,
  inAppOrder,
  messagesTitle,
  REMIND_CHOICES,
  remindWords,
  type UpNextItem,
} from "@storelah/shared/notify/up-next";

import { FlowToast, useFlowToast } from "@/features/numbers/FlowToast";
import { DrawerShell } from "@/features/setup/Drawer";
import { TickGlyph } from "@/renderer/tree/icons";
import { useUpNextHidden } from "@/store/up-next";
import { AppBadge } from "@/ui/AppBadge";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/Icon";
import { FloatingLayer, type WindowRect } from "@/ui/Menu";
import { EASE_PAGER, QUICK_FADE_IN } from "@/ui/motion";
import { PortalScope } from "@/ui/Portal";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Sticker } from "@/ui/Sticker";
import { Text } from "@/ui/Text";
import {
  COLORS,
  FONTS,
  SECONDARY_TEXT,
  UP_NEXT_DARK,
  useShelfInk,
  useUpNextInk,
  type ShelfInk,
  type UpNextInk,
} from "@/ui/tokens";

import { Glyph } from "./Shelf";
import type { Tickable, Ticked } from "./up-next";

/** The section's title, the sheet's and "Show items from"'s. */
export const MESSAGES_TITLE = "Messages";
export const SHOW_ITEMS_FROM = "Show items from";
export { SHEET_DONE };
/** What Done says: a to-do is ticked off in its app as well ("Done, and ticked off in To-do"), an alert only cleared. */
export const DONE_WORDS = {
  ticked: (appName: string) => `Done, and ticked off in ${appName}`,
  alert: "Done",
} as const;

/** Done's circle shows its tick this long before the row clears (the board's wClear). */
export const DONE_MS = 220;
/** Later's width under the row's right end, and how far a swipe goes to show it (`.w-row-later`, the board's 50 px). */
export const LATER = { width: 88, reveal: 50, hide: 30, holdMs: 500 };
/** A swipe's Later: an hour, as the board's. */
const LATER_SWIPE = REMIND_CHOICES[REMIND_CHOICES.length - 1];

/** The pill (`.shf-msg`): 60 tall, fully round, 24 in before its words and 12 after its 30 pt chevron. */
export const PILL = { height: 60, chevron: 30, skeleton: 286 };
/**
 * A row's tick (`.wlist .w-tick`): a 20 pt circle with a 1 pt ring, in a 44 pt target; the row 52 high. The target is
 * pulled `reach` into the sheet's left gutter (the board's -12 px) so the circle lines up with the badge, and the list
 * and each row reach as far into the gutter: React Native drops a touch outside a view that clips (a row clips for its
 * swipe, a scroll always does), so the whole 44 pt must sit inside both.
 */
export const TICK = { size: 20, ring: 1, hit: 44, row: 52, reach: 12 };

// The brand's ink (`--brand-ink`), light only as the phone is today.
const BRAND_INK = COLORS.brand;

/** An app as the sheet needs it: its name, and the template whose poster colours its badge. */
export type SheetApp = { slug: string; name: string; templateSlug?: string | null };

/** A group (`.wlist .w-gh`): 18 over its badge (2 for the first), 6 under it. */
export const GROUP = { top: 18, first: 2, under: 6 };

export type MessagesProps = {
  /** The items, most urgent first; null while they're read. */
  items: UpNextItem[] | null;
  /** The apps, in the person's order: the sheet's groups, each under its badge, and "Show items from"'s switches. */
  apps: readonly SheetApp[];
  /** Opens an item's app. */
  onOpen: (appSlug: string) => void;
  /** Ticks a to-do (./up-next.ts useTickDue). */
  onTick: (tick: Tickable, words?: string) => Ticked;
};

export function Messages({ items, apps, onOpen, onTick }: MessagesProps) {
  const ink = useUpNextInk();
  const shelf = useShelfInk();
  const [open, setOpen] = useState(false);
  const n = items?.length ?? 0;
  return (
    <View style={styles.section} testID="messages">
      {items === null ? (
        <Skeleton width={PILL.skeleton} height={PILL.height} radius={PILL.height / 2} style={styles.waiting} />
      ) : (
        <PressableScale
          onPress={() => setOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={messagesTitle(n)}
          style={[styles.pill, { backgroundColor: n ? shelf.msg : shelf.calm }, n ? null : styles.pillCalm]}
          testID="messages-tile"
        >
          <Text
            style={[styles.pillWords, { color: n ? shelf.msgInk : shelf.ink2 }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            tabular
            testID="messages-count"
          >
            {messagesTitle(n)}
          </Text>
          {n ? <Glyph name="chevron" size={PILL.chevron} color={shelf.msgInk} /> : null}
        </PressableScale>
      )}
      {open ? (
        <MessagesSheet
          items={items ?? []}
          apps={apps}
          ink={ink}
          shelf={shelf}
          onOpen={(slug) => {
            setOpen(false);
            onOpen(slug);
          }}
          onTick={onTick}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </View>
  );
}

/** What Undo puts back: a to-do ticked off, an alert cleared, or an item put off. */
type Step = { key: string; undo: () => void };

export function MessagesSheet({
  items,
  apps,
  ink,
  shelf,
  onOpen,
  onTick,
  onClose,
}: {
  items: UpNextItem[];
  apps: readonly SheetApp[];
  ink: UpNextInk;
  shelf: ShelfInk;
  onOpen: (appSlug: string) => void;
  onTick: (tick: Tickable, words?: string) => Ticked;
  onClose: () => void;
}) {
  const reduced = useReducedMotion();
  const say = useFlowToast((s) => s.say);
  const clearToast = useFlowToast((s) => s.clear);
  const hide = useUpNextHidden((s) => s.hide);
  const clearToday = useUpNextHidden((s) => s.clearToday);
  const unhide = useUpNextHidden((s) => s.unhide);
  const [steps, setSteps] = useState<Step[]>([]);
  // The rows whose circle has ticked and are about to clear.
  const [ticking, setTicking] = useState<ReadonlySet<string>>(new Set());
  // The row showing Later, swiped or held.
  const [revealed, setRevealed] = useState<string | null>(null);
  // The reminder times, open for which row, under what.
  const [menu, setMenu] = useState<{ key: string; anchor: WindowRect | null } | null>(null);
  // "…": "Show items from", drawn over this sheet from inside it.
  const [choosing, setChoosing] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  // Each app with anything to say, in the apps' order (the board's TEMPLATES order), its rows by urgency.
  const groups = useMemo(
    () =>
      groupByApp(
        inAppOrder(
          items,
          apps.map((a) => a.slug),
        ),
      ),
    [items, apps],
  );
  const templateOf = (slug: string) => apps.find((a) => a.slug === slug)?.templateSlug;

  const push = useCallback((step: Step) => setSteps((s) => [...s, step]), []);

  const done = useCallback(
    (x: UpNextItem) => {
      if (ticking.has(x.key)) return;
      haptic.selection();
      setRevealed(null);
      setTicking((s) => new Set(s).add(x.key));
      const clear = () => {
        setTicking((s) => {
          const next = new Set(s);
          next.delete(x.key);
          return next;
        });
        const { key, tick } = doneAction(x);
        if (tick) {
          const { undo } = onTick(tick, DONE_WORDS.ticked(x.appName));
          push({ key, undo });
        } else {
          clearToday(key);
          const undo = () => unhide(key);
          say(DONE_WORDS.alert, undo);
          push({ key, undo });
        }
      };
      if (reduced) clear();
      else timers.current.push(setTimeout(clear, DONE_MS));
    },
    [ticking, reduced, onTick, push, clearToday, unhide, say],
  );

  const later = useCallback(
    (key: string, label: string, minutes: number) => {
      haptic.selection();
      setRevealed(null);
      setMenu(null);
      hide(key, minutes);
      const undo = () => unhide(key);
      say(remindWords(label), undo);
      push({ key, undo });
    },
    [hide, unhide, say, push],
  );

  const undoLast = useCallback(() => {
    const last = steps.at(-1);
    if (!last) return;
    setSteps((s) => s.slice(0, -1));
    clearToast();
    last.undo();
  }, [steps, clearToast]);

  const openMenu = useCallback((key: string, at: View | null) => {
    setMenu({ key, anchor: null });
    at?.measureInWindow((x, y, width, height) => setMenu((m) => (m ? { ...m, anchor: { x, y, width, height } } : m)));
  }, []);

  return (
    <DrawerShell onClose={onClose} testID="messages-sheet">
      <PortalScope>
        <View style={styles.sheet}>
          <View style={styles.grab} />
          <View style={styles.sheetHead}>
            <Text style={styles.sheetTitle} accessibilityRole="header" numberOfLines={1}>
              {MESSAGES_TITLE}
            </Text>
            {steps.length ? (
              <Pressable onPress={undoLast} accessibilityRole="button" style={styles.undo} testID="messages-undo">
                <Text style={styles.undoWords}>Undo</Text>
              </Pressable>
            ) : null}
            <PressableScale
              onPress={() => setChoosing(true)}
              accessibilityRole="button"
              accessibilityLabel={SHOW_ITEMS_FROM}
              style={styles.more}
              testID="messages-more"
            >
              <Icon name="more" size={22} tone="ink2" />
            </PressableScale>
            <PressableScale
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={styles.close}
              testID="messages-close"
            >
              <Icon name="close" size={16} tone="ink2" />
            </PressableScale>
          </View>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.body} bounces={false} testID="messages-list">
            {groups.length ? (
              groups.map((g, k) => (
                <View key={g.appSlug} testID={`messages-group-${g.appSlug}`}>
                  <View
                    style={[styles.groupHead, k === 0 ? styles.groupFirst : null]}
                    accessibilityRole="header"
                    accessibilityLabel={g.appName}
                    testID={`messages-group-title-${g.appSlug}`}
                  >
                    <AppBadge
                      name={g.appName}
                      templateSlug={templateOf(g.appSlug)}
                      testID={`messages-badge-${g.appSlug}`}
                    />
                  </View>
                  {g.items.map((x, i) => (
                    <Row
                      key={x.key}
                      item={x}
                      first={i === 0}
                      ticked={ticking.has(x.key)}
                      revealed={revealed === x.key}
                      reduced={reduced}
                      shelf={shelf}
                      onDone={() => done(x)}
                      onLater={(at) => openMenu(x.key, at)}
                      onLaterNow={() => later(x.key, LATER_SWIPE.label, LATER_SWIPE.minutes)}
                      onReveal={(on) => setRevealed(on ? x.key : null)}
                      onOpen={() => onOpen(x.appSlug)}
                    />
                  ))}
                </View>
              ))
            ) : (
              <View style={styles.zero} testID="messages-zero">
                <Sticker id="bell" size={72} testID="messages-bell" />
                <Text style={styles.zeroWords}>{SHEET_DONE}</Text>
              </View>
            )}
          </ScrollView>
        </View>
        {menu ? (
          <RemindMenu
            anchor={menu.anchor}
            ink={ink}
            onPick={(label, minutes) => later(menu.key, label, minutes)}
            onClose={() => setMenu(null)}
          />
        ) : null}
        <FlowToast announce={false} />
        {choosing ? <ShowFromSheet apps={apps} onClose={() => setChoosing(false)} /> : null}
      </PortalScope>
    </DrawerShell>
  );
}

export function Row({
  item,
  first,
  ticked,
  revealed,
  reduced,
  shelf,
  onDone,
  onLater,
  onLaterNow,
  onReveal,
  onOpen,
}: {
  item: UpNextItem;
  first: boolean;
  ticked: boolean;
  revealed: boolean;
  reduced: boolean;
  shelf: ShelfInk;
  onDone: () => void;
  onLater: (at: View | null) => void;
  onLaterNow: () => void;
  onReveal: (on: boolean) => void;
  onOpen: () => void;
}) {
  const x = useSharedValue(0);
  const shown = useSharedValue(0);
  useEffect(() => {
    const to = revealed ? -LATER.width : 0;
    const t = { duration: reduced ? 0 : 200, easing: EASE_PAGER };
    x.set(withTiming(to, t));
    shown.set(withTiming(revealed ? 1 : 0, t));
  }, [revealed, reduced, x, shown]);
  const pan = useMemo(
    () =>
      Gesture.Pan()
        .withTestId(`messages-swipe-${item.key}`)
        .activeOffsetX([-8, 8])
        .failOffsetY([-10, 10])
        .onEnd((e) => {
          if (e.translationX < -LATER.reveal) scheduleOnRN(onReveal, true);
          else if (e.translationX > LATER.hide) scheduleOnRN(onReveal, false);
        }),
    [onReveal, item.key],
  );
  const hold = useMemo(
    () =>
      Gesture.LongPress()
        .minDuration(LATER.holdMs)
        .onStart(() => scheduleOnRN(onReveal, true)),
    [onReveal],
  );
  const gesture = useMemo(() => Gesture.Exclusive(pan, hold), [pan, hold]);
  const front = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  // Later paints nothing until the row moves: no second colour at rest.
  const laterStyle = useAnimatedStyle(() => ({ opacity: shown.get() }));
  const laterAt = useRef<View>(null);
  return (
    <View
      style={styles.row}
      accessible
      accessibilityLabel={[item.row.title, item.row.right].filter(Boolean).join(", ")}
      accessibilityActions={[
        { name: "activate", label: `Open ${item.appName}` },
        { name: "done", label: "Done" },
        { name: "later", label: "Later" },
      ]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === "done") onDone();
        else if (e.nativeEvent.actionName === "later") onLaterNow();
        else onOpen();
      }}
      testID={`messages-row-${item.key}`}
    >
      {first ? null : (
        <View style={[styles.line, { backgroundColor: shelf.line }]} testID={`messages-line-${item.key}`} />
      )}
      <Animated.View
        ref={laterAt}
        collapsable={false}
        style={[styles.later, first ? null : styles.laterLined, laterStyle]}
        pointerEvents={revealed ? "auto" : "none"}
      >
        <Pressable
          onPress={() => onLater(laterAt.current)}
          accessibilityRole="button"
          accessibilityLabel={`Later: ${item.title}`}
          style={styles.laterButton}
          testID={`messages-later-${item.key}`}
        >
          <Text style={styles.laterWords}>Later</Text>
        </Pressable>
      </Animated.View>
      <GestureDetector gesture={gesture}>
        <Animated.View style={[styles.front, { backgroundColor: shelf.page }, front]}>
          <Pressable
            onPress={onDone}
            accessibilityRole="button"
            accessibilityLabel={`Done: ${item.title}`}
            style={styles.tick}
            testID={`messages-done-${item.key}`}
          >
            <View
              style={[styles.ring, { borderColor: shelf.tick }, ticked ? styles.ringOn : null]}
              testID={ticked ? "messages-ticked" : `messages-ring-${item.key}`}
            >
              {ticked ? <TickGlyph size={11} color={COLORS.accentInk} /> : null}
            </View>
          </Pressable>
          <Pressable
            onPress={onOpen}
            accessibilityRole="button"
            accessibilityHint={`Opens ${item.appName}`}
            style={styles.rowWords}
            testID={`messages-open-${item.key}`}
          >
            <Text style={[styles.rowTitle, { color: shelf.ink }]} numberOfLines={1}>
              {item.row.title}
            </Text>
          </Pressable>
          {item.row.right ? (
            <Text
              style={[styles.right, { color: shelf.ink3 }]}
              numberOfLines={1}
              tabular
              testID={`messages-right-${item.key}`}
            >
              {item.row.right}
            </Text>
          ) : null}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

/** Later's reminder times, a pull-down menu by its button (HIG pull-down buttons: three choices, no title). */
export function RemindMenu({
  anchor,
  ink,
  onPick,
  onClose,
}: {
  anchor: WindowRect | null;
  ink: UpNextInk;
  onPick: (label: string, minutes: number) => void;
  onClose: () => void;
}) {
  return (
    <FloatingLayer anchor={anchor} align="start" onClose={onClose} backdropTestID="messages-menu-backdrop">
      <Animated.View
        entering={QUICK_FADE_IN}
        accessibilityRole="menu"
        accessibilityLabel="Remind me in"
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
        style={[styles.menu, { boxShadow: ink.menuShadow }]}
        testID="messages-menu"
      >
        <BlurView intensity={30} tint={ink === UP_NEXT_DARK ? "dark" : "light"} style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: ink.menu }]} />
        {REMIND_CHOICES.map((c) => (
          <Pressable
            key={c.minutes}
            onPress={() => onPick(c.label, c.minutes)}
            accessibilityRole="menuitem"
            accessibilityLabel={c.label}
            style={({ pressed }) => [styles.menuRow, pressed ? { backgroundColor: ink.button } : null]}
            testID={`messages-remind-${c.minutes}`}
          >
            <Text style={[styles.menuWords, { color: ink.ink }]}>{c.label}</Text>
          </Pressable>
        ))}
      </Animated.View>
    </FloatingLayer>
  );
}

/** "Show items from": a switch per app; Done keeps them, the scrim leaves them as they were. */
export function ShowFromSheet({ apps, onClose }: { apps: readonly SheetApp[]; onClose: () => void }) {
  const off = useUpNextHidden((s) => s.off);
  const setOff = useUpNextHidden((s) => s.setOff);
  const [draft, setDraft] = useState<Record<string, true>>(off);
  const save = () => {
    setOff(draft);
    onClose();
  };
  return (
    <DrawerShell onClose={onClose} testID="messages-show-from">
      <View style={styles.sheet}>
        <View style={styles.grab} />
        <View style={styles.sheetHead}>
          <Text style={styles.sheetTitle} accessibilityRole="header" numberOfLines={1}>
            {MESSAGES_TITLE}
          </Text>
          <Pressable onPress={save} accessibilityRole="button" style={styles.undo} testID="messages-show-done">
            <Text style={[styles.undoWords, styles.doneWords]}>Done</Text>
          </Pressable>
        </View>
        <View style={styles.showBody}>
          <Text style={styles.showHead} accessibilityRole="header">
            {SHOW_ITEMS_FROM}
          </Text>
          <View style={styles.list}>
            {apps.map((a, i) => (
              <View key={a.slug} style={[styles.li, i ? styles.liLine : null]}>
                <Text style={styles.liWords} numberOfLines={1}>
                  {a.name}
                </Text>
                <Switch
                  value={!draft[a.slug]}
                  onValueChange={(on) =>
                    setDraft((d) => {
                      const { [a.slug]: _was, ...rest } = d;
                      return on ? rest : { ...rest, [a.slug]: true };
                    })
                  }
                  trackColor={{ true: COLORS.brand, false: COLORS.lineStrong }}
                  accessibilityLabel={`${SHOW_ITEMS_FROM} ${a.name}`}
                  testID={`messages-show-${a.slug}`}
                />
              </View>
            ))}
          </View>
        </View>
      </View>
    </DrawerShell>
  );
}

const styles = StyleSheet.create({
  // The pill starts at the gutter and is as wide as its words (`.shf-msg`: inline-flex, never wider than the page).
  section: { alignItems: "flex-start" },
  waiting: { maxWidth: "100%" },
  // `.shf-msg`: 60 tall, fully round, 24 in before the words, 12 after the chevron, 4 between.
  pill: {
    maxWidth: "100%",
    minHeight: PILL.height,
    paddingLeft: 24,
    paddingRight: 12,
    borderRadius: PILL.height / 2,
    borderCurve: "continuous",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  // All caught up has no chevron: its words sit 24 in at both ends.
  pillCalm: { paddingRight: 24 },
  // 32 on a 38 line, semibold, -0.035em.
  pillWords: { flexShrink: 1, fontFamily: FONTS.semibold, fontSize: 32, lineHeight: 38, letterSpacing: -1.12 },
  // `.sheet-up.wlist`.
  sheet: { flexShrink: 1, minHeight: 0, paddingTop: 8, paddingHorizontal: 16, gap: 14 },
  grab: { alignSelf: "center", width: 36, height: 5, borderRadius: 3, backgroundColor: COLORS.lineStrong },
  sheetHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  sheetTitle: {
    flex: 1,
    fontFamily: FONTS.semibold,
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.48,
    color: COLORS.ink,
  },
  undo: { height: 44, paddingHorizontal: 8, justifyContent: "center" },
  undoWords: { fontFamily: FONTS.medium, fontSize: 17, lineHeight: 22, color: BRAND_INK },
  doneWords: { fontFamily: FONTS.semibold },
  // `.wlist .w-more`: 32 round beside the close, its dots 22.
  more: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  close: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.surface2,
    alignItems: "center",
    justifyContent: "center",
  },
  // The list reaches TICK.reach into the sheet's left gutter, so a tick's target is inside the scroll's clip.
  scroll: { flexGrow: 0, flexShrink: 1, marginLeft: -TICK.reach },
  // `.wlist .wlist-body`: 4 in at its sides (on the left, past the list's reach into the gutter), 24 at its foot.
  body: { paddingLeft: 4 + TICK.reach, paddingRight: 4, paddingBottom: 24 },
  // `.wlist .w-gh`: the app's badge, 18 over it (2 for the first group) and 6 under; no hairline under it.
  groupHead: { flexDirection: "row", marginTop: GROUP.top, paddingBottom: GROUP.under },
  groupFirst: { marginTop: GROUP.first },
  // `.w-row`: clips the swipe. It reaches TICK.reach into the gutter and pads back by as much, so its line, Later and
  // words sit where the board has them while the tick's whole target is inside the clip.
  row: { overflow: "hidden", marginLeft: -TICK.reach, paddingLeft: TICK.reach },
  // `.w-row + .w-row`'s 1 pt hairline, from the row's edge (not the gutter); Later starts under it.
  line: { height: 1 },
  laterLined: { top: 1 },
  // `.wlist .w-row-front`: one 52 pt line on the page's white: the tick's column (38: its 44 pt target pulled 12 left,
  // into the row's reach, so the circle sits at the row's edge), the title, then the right side 12 after it.
  front: { flexDirection: "row", alignItems: "center", minHeight: TICK.row },
  tick: {
    width: TICK.hit,
    height: TICK.hit,
    marginLeft: -TICK.reach,
    marginRight: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  // A 20 pt circle with a 1 pt ring, just visible on the white; ticked, the brand's blue with the tick.
  ring: {
    width: TICK.size,
    height: TICK.size,
    borderRadius: TICK.size / 2,
    borderWidth: TICK.ring,
    alignItems: "center",
    justifyContent: "center",
  },
  ringOn: { backgroundColor: COLORS.brand, borderColor: COLORS.brand },
  // `.w-title`: its own 44 pt target, one line.
  rowWords: { flex: 1, minWidth: 0, minHeight: TICK.hit, justifyContent: "center" },
  rowTitle: { fontFamily: FONTS.medium, fontSize: 17, lineHeight: 22 },
  // `.w-r`: 12 after the title, in the lighter grey.
  right: { flexShrink: 0, paddingLeft: 12, fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
  // `.w-row-later`: 88 under the row's right end, the brand's blue.
  later: { position: "absolute", top: 0, right: 0, bottom: 0, width: LATER.width, backgroundColor: COLORS.brand },
  laterButton: { flex: 1, alignItems: "center", justifyContent: "center" },
  laterWords: { fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 20, color: COLORS.accentInk },
  zero: { alignItems: "center", gap: 8, paddingVertical: 28, paddingHorizontal: 16 },
  zeroWords: { fontFamily: FONTS.semibold, fontSize: 17, lineHeight: 22, color: COLORS.ink, textAlign: "center" },
  menu: { width: 200, padding: 6, borderRadius: 18, borderCurve: "continuous", overflow: "hidden" },
  menuRow: { height: 44, paddingHorizontal: 12, borderRadius: 12, justifyContent: "center" },
  menuWords: { fontFamily: FONTS.regular, fontSize: 17, lineHeight: 22 },
  // "Show items from" (`.te-body`, `.list`, `.li`).
  showBody: { gap: 12, paddingBottom: 8 },
  showHead: { paddingHorizontal: 16, fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18, color: SECONDARY_TEXT },
  list: { backgroundColor: COLORS.surface, borderRadius: 20, borderCurve: "continuous", paddingHorizontal: 16 },
  li: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 52 },
  liLine: { borderTopWidth: 1, borderTopColor: COLORS.line },
  liWords: { flexShrink: 1, fontFamily: FONTS.regular, fontSize: 17, lineHeight: 22, color: COLORS.ink },
});
