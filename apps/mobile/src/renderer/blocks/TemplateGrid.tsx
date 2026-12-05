// A table on an app whose template gives it a `data` config (`poc.html` gridHtml), built beside DataGrid and fed by
// templates/data-view.ts: a grey header strip that stays under the bar and follows the table sideways, 48 pt rows parted by
// hairlines, the first column pinned with a soft shadow only once scrolled sideways, and a just-saved row tinted. A row
// a person typed swipes left to show its one action (round 93, one meaning per gesture: Done where the row can be done,
// a to-do; else Delete). A left drag on such a row is the row's on the first try, and its pinned cell stays put while
// the cells under it slide; the table's sideways scroll takes the drags the row doesn't (round 93's simulator check:
// on Expenses' wide table the first swipe scrolled the table and the pinned name slid out of sight), and its head
// drags it sideways too, as the board's head scrolls with its table. A tap opens the row. Rows aren't virtualised:
// fine at a few pages, as DataGrid.
//
// Board v103 (round 60's type, rounds 75b and 77): cells 400 16/22, the head 500 14/20; while rows are read, and while
// more are on their way, three skeleton rows (`.lt-sk`), never a spinner; with none, what the page gives (`empty`, the
// one empty state).
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  scrollTo,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withDecay,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { scheduleOnRN } from "react-native-worklets";

import type { TableColumn, TableRowModel } from "@storelah/shared/templates/data-view";
import { readableOn } from "@storelah/shared/theme/palettes";

import { TickGlyph } from "@/renderer/tree/icons";
import { useRowTinted } from "@/store/tinted";
import { EASE_PAGER } from "@/ui/motion";
import { usePageSwipe } from "@/ui/page-swipe";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { FONTS, PIN_SHADOW, useLookInk, useSchemed, useThemedStyles, type ThemeLook } from "@/ui/tokens";

const ROW = 48;
const HEAD = 32;
/** How far a row swipes open, and past which half it stays open. */
const REVEAL = 84;
const SLIDE = { duration: 200, easing: EASE_PAGER };

/** The type (board v103 `.ltable`, round 60): cells 400 16/22, the head 500 14/20. */
export const GRID_TYPE = { cell: { size: 16, line: 22 }, head: { size: 14, line: 20 } };

/**
 * What a row's left swipe shows (round 93, AUDIT #4): "Done" on a to-do that can still be done, in the ink as
 * Notifications' Done; "Delete" on any other typed row, in the late red. Never both for one kind of row.
 */
export type GridSwipe = {
  word: "Done" | "Delete";
  /** Whether this row swipes (a row the app added never does). */
  can: (row: TableRowModel) => boolean;
  onPress: (row: TableRowModel) => void;
};

/**
 * Whether a drag that began on row `at` is the row's swipe, from how far it has moved (`mx`, `my`): "wait" until it
 * has moved 8 sideways, "pass" to the scrolls (a mostly vertical drag, a right drag on a closed row, a row that
 * doesn't swipe, a row beside the open one), "row" for a left drag on a row that swipes, wherever the table's sideways
 * scroll stands, and either way on the row resting open (`opened`), to close it.
 */
export function swipeClaim(
  mx: number,
  my: number,
  at: number,
  opened: number,
  swipes: boolean,
): "wait" | "row" | "pass" {
  "worklet";
  if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) return "pass";
  if (Math.abs(mx) <= 8) return "wait";
  return opened === at || (mx < 0 && opened < 0 && swipes) ? "row" : "pass";
}

/** A cell's width in Geist, close enough without a canvas: 16 pt in a row, 14 in the head. */
export function measureCell(text: string, header: boolean): number {
  let units = 0;
  for (const ch of text) units += /[0-9]/.test(ch) ? 0.6 : /[A-Z]/.test(ch) ? 0.66 : /[il.,'’ ]/.test(ch) ? 0.3 : 0.54;
  return units * (header ? GRID_TYPE.head.size * (15.5 / 15) : GRID_TYPE.cell.size);
}

/** Three rows' bones (`.lt-sk`): 48 high, 16 in, bars of 140, 56 and 92 by 14, 28 apart, a hairline under each. */
export function GridBones({ testID }: { testID: string }) {
  const themed = useThemedStyles(makeThemed);
  return (
    <View testID={testID}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={[styles.bones, themed.line]}>
          <Skeleton width={140} height={14} radius={6} />
          <Skeleton width={56} height={14} radius={6} />
          <Skeleton width={92} height={14} radius={6} />
        </View>
      ))}
    </View>
  );
}

const Cell = memo(function Cell({
  words,
  width,
  column,
  pinned,
}: {
  words: string;
  width: number;
  column: TableColumn;
  pinned: boolean;
}) {
  // A yes is a tick in the app's own colour (`poc.html` `.tdt td.dn`: `--c-spent`, To-do's orange, its peach in dark).
  const look = useLookInk();
  const themed = useThemedStyles(makeThemed);
  if (column.tick)
    return (
      <View style={[styles.cell, themed.line, styles.tick, { width }]}>
        {words ? <TickGlyph color={look.accent} /> : null}
      </View>
    );
  return (
    <View
      style={[styles.cell, themed.line, { width }, pinned ? styles.pinPad : null, column.right ? styles.right : null]}
    >
      <Text style={[styles.words, pinned ? themed.ink : themed.ink2]} tabular={column.right} numberOfLines={1}>
        {words}
      </Text>
    </View>
  );
});

/** One half of a row: the pinned column reads the whole row out; the other is the same target, hidden from VoiceOver. */
const RowHalf = memo(function RowHalf({
  row,
  from,
  to,
  columns,
  widths,
  width,
  slide,
  onPress,
  testID,
}: {
  row: TableRowModel;
  from: number;
  to: number;
  columns: readonly TableColumn[];
  widths: readonly number[];
  /** The whole half's width, so its hairline runs to the screen's edge. */
  width: number;
  slide: object | null;
  onPress: (row: TableRowModel) => void;
  testID?: string;
}) {
  const tinted = useRowTinted(row.id);
  const themed = useThemedStyles(makeThemed);
  const pinned = from === 0;
  return (
    <Animated.View
      style={slide}
      accessibilityElementsHidden={!pinned}
      importantForAccessibility={pinned ? "auto" : "no-hide-descendants"}
    >
      <PressableScale
        onPress={() => onPress(row)}
        feedback="opacity"
        haptic="selection"
        accessibilityRole="button"
        accessibilityLabel={row.said}
        style={[styles.row, { width }, tinted ? themed.tint : themed.row]}
        testID={testID}
      >
        {row.cells.slice(from, to).map((words, j) => (
          <Cell key={j} words={words} width={widths[from + j]} column={columns[from + j]} pinned={pinned} />
        ))}
        {pinned ? null : <View style={[styles.grow, themed.line]} />}
      </PressableScale>
    </Animated.View>
  );
});

export function TemplateGrid({
  columns,
  rows,
  widths,
  scrollY,
  topInset,
  swipe: action,
  loading,
  more = false,
  empty,
  onRowPress,
  testID,
}: {
  columns: readonly TableColumn[];
  rows: readonly TableRowModel[];
  widths: readonly number[];
  /** The page's scroll, so the header strip stays under its bar. */
  scrollY: SharedValue<number>;
  topInset: number;
  /** What a row's left swipe shows, or null for none. */
  swipe: GridSwipe | null;
  /** The first rows are being read: bones in their place. */
  loading: boolean;
  /** More rows are on their way: bones after the rows. */
  more?: boolean;
  /** What stands in for no rows (the empty state). */
  empty: ReactNode;
  onRowPress: (row: TableRowModel) => void;
  testID: string;
}) {
  const { width: screen } = useWindowDimensions();
  const pinned = widths[0] ?? 0;
  const rest = widths.slice(1).reduce((a, b) => a + b, 0);
  const scrolls = pinned + rest > screen;
  const restWidth = Math.max(rest, screen - pinned);

  const stickAt = useSharedValue(0);
  const scrollX = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    scrollX.set(e.contentOffset.x);
  });
  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      stickAt.set(e.nativeEvent.layout.y - topInset);
    },
    [stickAt, topInset],
  );
  const stuck = useAnimatedStyle(() => ({ transform: [{ translateY: Math.max(0, scrollY.get() - stickAt.get()) }] }));
  const follows = useAnimatedStyle(() => ({ transform: [{ translateX: -scrollX.get() }] }));
  // The pinned column's shadow once scrolled sideways (`--pin-shadow`): faint on the white, deeper on the dark page.
  const pin = useSchemed(PIN_SHADOW);
  const pinOpacity = pin.opacity;
  const shadow = useAnimatedStyle(() => ({ shadowOpacity: scrollX.get() > 0 ? pinOpacity : 0 }));
  const themed = useThemedStyles(makeThemed);

  // The swipe. One row moves at a time: `active` is which, for React; `opened` is which rests open, for the gesture.
  const [active, setActive] = useState(-1);
  const dx = useSharedValue(0);
  const base = useSharedValue(0);
  const opened = useSharedValue(-1);
  const moving = useSharedValue(-1);
  const start = useSharedValue({ x: 0, y: 0, row: -1 });
  const swipeable = useSharedValue<boolean[]>([]);
  useEffect(() => {
    swipeable.set(rows.map((r) => !!action?.can(r)));
  }, [rows, action, swipeable]);
  const swipes = !!action;
  const close = useCallback(() => {
    opened.set(-1);
    dx.set(
      withTiming(0, SLIDE, (done) => {
        if (done) scheduleOnRN(setActive, -1);
      }),
    );
  }, [dx, opened]);
  // A search or a delete moves the rows under it.
  const [rowsSeen, setRowsSeen] = useState(rows);
  if (rows !== rowsSeen) {
    setRowsSeen(rows);
    setActive(-1);
  }
  useEffect(() => {
    opened.set(-1);
    dx.set(0);
  }, [rows, dx, opened]);

  // On an app page that swipes to the next app, a drag on the grid is the grid's (`poc.html` PG_SKIP .ltable): its
  // row's swipe and its sideways scroll both hold the page still.
  const page = usePageSwipe();
  const swipe = useMemo(() => {
    const pan = Gesture.Pan()
      .withTestId(`${testID}-swipe`)
      .enabled(swipes)
      .manualActivation(true)
      .onTouchesDown((e) => {
        const t = e.changedTouches[0];
        if (t) start.set({ x: t.absoluteX, y: t.absoluteY, row: Math.floor(t.y / ROW) });
      })
      .onTouchesMove((e, state) => {
        const t = e.allTouches[0];
        if (!t) return;
        const at = start.get().row;
        const claim = swipeClaim(
          t.absoluteX - start.get().x,
          t.absoluteY - start.get().y,
          at,
          opened.get(),
          swipeable.get()[at] === true,
        );
        if (claim === "row") state.activate();
        else if (claim === "pass") state.fail();
      })
      .onStart(() => {
        moving.set(start.get().row);
        base.set(opened.get() === moving.get() ? -REVEAL : 0);
        scheduleOnRN(setActive, moving.get());
      })
      .onUpdate((e) => {
        dx.set(Math.max(-REVEAL, Math.min(0, base.get() + e.translationX)));
      })
      .onEnd(() => {
        if (dx.get() < -REVEAL / 2) {
          opened.set(moving.get());
          dx.set(withTiming(-REVEAL, SLIDE));
        } else {
          opened.set(-1);
          dx.set(
            withTiming(0, SLIDE, (done) => {
              if (done) scheduleOnRN(setActive, -1);
            }),
          );
        }
      });
    return page ? pan.blocksExternalGesture(page) : pan;
  }, [testID, swipes, start, opened, swipeable, moving, base, dx, page]);
  // The sideways scroll waits to see whether the row wants the drag.
  const sideways = useMemo(() => {
    const native = Gesture.Native().requireExternalGestureToFail(swipe);
    return page ? native.blocksExternalGesture(page) : native;
  }, [swipe, page]);

  // The head drags the table sideways (the board's head scrolls with its table), gliding on when let go: with rows that
  // take a left drag, the way to the columns off to the right.
  const scroller = useAnimatedRef<Animated.ScrollView>();
  const room = Math.max(0, restWidth - (screen - pinned));
  const headFrom = useSharedValue(0);
  const headX = useSharedValue(-1);
  useAnimatedReaction(
    () => headX.get(),
    (x) => {
      if (x >= 0) scrollTo(scroller, x, 0, false);
    },
  );
  const headDrag = useMemo(() => {
    const pan = Gesture.Pan()
      .withTestId(`${testID}-head-drag`)
      .enabled(scrolls)
      .activeOffsetX([-8, 8])
      .failOffsetY([-10, 10])
      .onBegin(() => {
        cancelAnimation(headX);
      })
      .onStart(() => {
        headFrom.set(scrollX.get());
      })
      .onUpdate((e) => {
        headX.set(Math.max(0, Math.min(room, headFrom.get() - e.translationX)));
      })
      .onEnd((e) => {
        headX.set(withDecay({ velocity: -e.velocityX, clamp: [0, room] }));
      });
    return page ? pan.blocksExternalGesture(page) : pan;
  }, [testID, scrolls, room, headX, headFrom, scrollX, page]);

  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: dx.get() }] }));
  const reveal = useAnimatedStyle(() => ({ width: -dx.get() }));
  // Read by the tap from a ref, so the tap stays the same function and a swipe redraws only the row it moves, not
  // every row of a long table.
  const activeNow = useRef(active);
  useEffect(() => {
    activeNow.current = active;
  }, [active]);
  const press = useCallback(
    (row: TableRowModel) => {
      // A tap anywhere shuts a row that's open, and does nothing else.
      if (activeNow.current >= 0) close();
      else onRowPress(row);
    },
    [close, onRowPress],
  );

  return (
    <View
      onLayout={onLayout}
      style={rows.length === 0 && !loading ? styles.fill : null}
      testID={testID}
      accessibilityLabel="Table"
    >
      <GestureDetector gesture={headDrag}>
        <Animated.View
          style={[styles.head, themed.head, stuck]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Animated.View style={[styles.headRest, { left: pinned, width: restWidth }, follows]}>
            {columns.slice(1).map((c, j) => (
              <View
                key={c.label}
                style={[styles.headCell, themed.line, { width: widths[j + 1] }, c.right ? styles.right : null]}
              >
                <Text style={[styles.headWords, themed.secondary]} numberOfLines={1}>
                  {c.label}
                </Text>
              </View>
            ))}
          </Animated.View>
          {columns[0] ? (
            <Animated.View
              style={[
                styles.headCell,
                themed.line,
                styles.headPin,
                themed.head,
                styles.pinPad,
                { width: pinned },
                shadow,
              ]}
            >
              <Text style={[styles.headWords, themed.secondary]} numberOfLines={1}>
                {columns[0].label}
              </Text>
            </Animated.View>
          ) : null}
        </Animated.View>
      </GestureDetector>
      <GestureDetector gesture={swipe}>
        <View style={styles.body} testID={`${testID}-body`}>
          <GestureDetector gesture={sideways}>
            <Animated.ScrollView
              ref={scroller}
              horizontal
              bounces={false}
              showsHorizontalScrollIndicator={false}
              scrollEventThrottle={16}
              onScroll={onScroll}
              style={[styles.scroller, { marginLeft: pinned }]}
              contentContainerStyle={{ width: restWidth }}
              testID={`${testID}-scroll`}
            >
              <View>
                {rows.map((row, i) => (
                  <RowHalf
                    key={row.id}
                    row={row}
                    from={1}
                    to={columns.length}
                    columns={columns}
                    widths={widths}
                    width={restWidth}
                    slide={i === active ? slide : null}
                    onPress={press}
                  />
                ))}
              </View>
            </Animated.ScrollView>
          </GestureDetector>
          <Animated.View style={[styles.pinned, { width: pinned }, shadow]}>
            {rows.map((row, i) => (
              <RowHalf
                key={row.id}
                row={row}
                from={0}
                to={1}
                columns={columns}
                widths={widths}
                width={pinned}
                slide={null}
                onPress={press}
                testID={`${testID}-row-${row.seq}`}
              />
            ))}
          </Animated.View>
          {action && active >= 0 && rows[active] ? (
            <Animated.View
              style={[
                styles.delete,
                action.word === "Done" ? themed.done : themed.delete,
                { top: active * ROW },
                reveal,
              ]}
            >
              <PressableScale
                onPress={() => action.onPress(rows[active])}
                feedback="opacity"
                accessibilityRole="button"
                accessibilityLabel={action.word}
                style={styles.deleteButton}
                testID={`${testID}-${action.word.toLowerCase()}`}
              >
                <Text
                  style={[styles.deleteWords, action.word === "Done" ? themed.doneWords : themed.deleteWords]}
                  numberOfLines={1}
                >
                  {action.word}
                </Text>
              </PressableScale>
            </Animated.View>
          ) : null}
        </View>
      </GestureDetector>
      {rows.length === 0 ? (
        loading ? (
          <GridBones testID={`${testID}-loading`} />
        ) : (
          empty
        )
      ) : more ? (
        <GridBones testID={`${testID}-more`} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // With no rows, into the room the page leaves it, for the empty state to stand in its middle (round 87).
  fill: { flexGrow: 1 },
  head: { height: HEAD, zIndex: 4, overflow: "hidden" },
  headRest: { position: "absolute", top: 0, flexDirection: "row" },
  headCell: {
    height: HEAD,
    paddingHorizontal: 12,
    justifyContent: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headPin: {
    shadowColor: PIN_SHADOW.light.color,
    shadowOffset: { width: 4, height: 0 },
    shadowRadius: 4,
  },
  headWords: {
    fontFamily: FONTS.medium,
    fontSize: GRID_TYPE.head.size,
    lineHeight: GRID_TYPE.head.line,
  },
  body: { position: "relative" },
  // Not clipped, so a swiped row's cells show where its pinned half has moved from. The pinned rows cover the rest.
  scroller: { flexGrow: 0, overflow: "visible" },
  pinned: {
    position: "absolute",
    left: 0,
    top: 0,
    zIndex: 2,
    shadowColor: PIN_SHADOW.light.color,
    shadowOffset: { width: 4, height: 0 },
    shadowRadius: 4,
  },
  row: { flexDirection: "row" },
  cell: {
    height: ROW,
    paddingHorizontal: 12,
    justifyContent: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pinPad: { paddingLeft: 16 },
  right: { alignItems: "flex-end" },
  // `.tdt td.dn`: a yes is a tick in the middle of its cell.
  tick: { alignItems: "center" },
  grow: { flex: 1, height: ROW, borderBottomWidth: StyleSheet.hairlineWidth },
  words: {
    fontFamily: FONTS.regular,
    fontSize: GRID_TYPE.cell.size,
    lineHeight: GRID_TYPE.cell.line,
  },
  delete: { position: "absolute", right: 0, height: ROW, zIndex: 3, overflow: "hidden" },
  deleteButton: { width: REVEAL, height: ROW, alignItems: "center", justifyContent: "center" },
  // `.xdel` (board v103): SemiBold 16.
  deleteWords: { fontFamily: FONTS.semibold, fontSize: 16, lineHeight: 22 },
  // `.lt-sk`.
  bones: {
    height: ROW,
    flexDirection: "row",
    alignItems: "center",
    gap: 28,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
});

// Colour only, one set per scheme (useThemedStyles), the board's `.ltable` in each: the head's grey (`--surface`) and its
// words (`--ink-3`), the rows on the page (`--bg`), a just-saved row's wash (`--new`), the hairlines (`--line`), the
// cells in ink-2 and the pinned one in ink, Delete in the late red with its words readable on it, and Done in the ink
// with the page's colour for its words (Notifications' `.n-done`, round 93).
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    head: { backgroundColor: t.ink.surface },
    secondary: { color: t.secondaryText },
    row: { backgroundColor: t.ink.bg },
    tint: { backgroundColor: t.newWash },
    line: { borderBottomColor: t.ink.line },
    ink: { color: t.ink.ink },
    ink2: { color: t.ink.ink2 },
    delete: { backgroundColor: t.over },
    deleteWords: { color: readableOn(t.over).ink },
    done: { backgroundColor: t.ink.ink },
    doneWords: { color: t.ink.bg },
  });
