// `weekTiles`: the page's week as seven tiles, four a row with 6 pt between them, Monday first, round, with no eighth
// (the Templates board's tdWeekTiles, `.wk-tbl`, `.wt`): grey tiles on the page, as v70's week has no card of its own, or
// white ones on a card's grey (revision 4's week). Each day leads with its date, large at the top left (round 41: "the
// date number above the day … bigger"), its short name under it ("Today" in the app's ink on today's), then each
// list with to-dos still to do that day, how many and its word, quiet in grey (the darker grey on grey tiles, so it
// reads at 4.5:1), in the app's ink on the day picked; else a tick, grey with nothing that day, in the app's colour when
// all are done, read out as "Free" or "All done". Today also has a badge of how many are still to do in the app's colour,
// on the tile's top-right corner, ringed in grey (not on a template's small phone, which has no room for it). The day
// picked takes a soft fill of the app's colour. Under the tiles (`dots`, revision 4 only), a dot for each week of the
// week's month, its own a dash.
// With `strip` (revision 9, board v93 `.wk-strip`, round 50 and later) the week is one row of seven days instead: each
// its weekday (500 13/16, the quiet grey; today's in ink, SemiBold) over its date (500 17, the quiet grey); no counts,
// no ticks and no dots. Its list always shows under it. One mark per meaning (round 80, the founder, 1 Dec: "Remove the
// blue colour. Indicate today as the underline date, and the current circular grey colour will be the selected date
// indicator, simple as that"; round 97: "make it well padded square grey box instead"): the day picked is one grey
// rounded square (`surface`, radius 10, 46 wide, 10 above and below) round its weekday and number, its number SemiBold
// in ink; today's number SemiBold in ink over the 2 pt underline 4 under its baseline that the calendars give
// today (calendarGrid.tsx); today picked has both. No blue anywhere.
// Nothing picked is today, on the week that holds it; a tap on another day picks it and opens its list (`show`), on the
// picked one folds or opens it. While the summary shows a set in the fold (`set`), no day is picked, and a tap on a day
// goes back to it, open.
import { useContext } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { weekOfMonth } from "@storelah/shared/blocks/pages";
import { addDays } from "@storelah/shared/money/ymd";

import { CapTextScale, Text } from "@/ui/Text";
import { COLORS, FONTS, TODO_POSTER, useTheme, useThemedStyles, type ThemeLook } from "@/ui/tokens";
import { Underline } from "@/ui/Underline";

import { useBound, useStateValue, useTree, type BlockProps } from "./bind";
import { OnCardContext } from "./card";
import { TickGlyph } from "./icons";
import { useDayLook } from "./look";
import { useForgetKept, useSetShown } from "./sets";
import { isDone, listsIn, listsOn, pickedDay, weekday, type ListDay } from "./todo";

const SHORT = (date: string) => weekday(date).slice(0, 3);

/** How many of each list are still to do, or why none are: what a day says, and what VoiceOver reads for it. */
export function tileCounts(days: readonly ListDay[], doneField: string | undefined) {
  const left = days
    .map((d) => ({ label: d.list.label, tone: d.list.tone, n: d.rows.filter((r) => !isDone(r, doneField)).length }))
    .filter((l) => l.n > 0);
  const any = days.some((d) => d.count > 0);
  return { left, rest: left.length ? null : any ? "allDone" : "free" } as const;
}

/** How the strip marks a day (round 80): `selected`, the day picked, on the grey disc; `today` underlined. */
export type StripMark = { selected: boolean; today: boolean };

/** How the strip marks `date`: each mark says one thing, so today picked has both and a day neither has none. */
export function stripMark(date: string, picked: string | null, today: string): StripMark {
  return { selected: date === picked, today: date === today };
}

/** The strip's date type (`.ws .n`: 500 17/20), and today's underline under it: the calendars' 2 thick, 4 under. */
const STRIP_DATE = { fontSize: 17, lineHeight: 20 } as const;
const TODAY_LINE = { thickness: 2, offset: 4 } as const;

export function WeekTilesBlock({ node }: BlockProps) {
  return node.strip ? <WeekStrip node={node} /> : <WeekTiles node={node} />;
}

function WeekStrip({ node }: BlockProps) {
  const scope = useBound(node);
  const { config, today } = useTree();
  const t = useTheme();
  const themed = useThemedStyles(makeThemed);
  const [stored, setPick] = useStateValue(String(node.pick));
  const [, setOpen] = useStateValue(String(node.show));
  const [set, setSet] = useSetShown(node.set);
  const forget = useForgetKept();
  const from = (scope.page as { from?: string } | undefined)?.from;
  if (!from) return null;
  const lists = listsIn(node);
  const picked = set ? null : pickedDay(stored, String(node.pick), scope, config, today);
  const tap = (date: string) => {
    if (set) {
      forget();
      setSet(null);
    }
    setPick(date);
    setOpen(true);
  };
  return (
    <CapTextScale max={1.3}>
      <View style={styles.strip} testID={node.id}>
        {Array.from({ length: 7 }, (_, k) => {
          const date = addDays(from, k);
          const { left, rest } = tileCounts(listsOn(lists, scope, date), config.doneField);
          const words = rest === "free" ? String(node.free) : rest === "allDone" ? String(node.allDone) : "";
          const said = left.length ? `${left.map((l) => `${l.n} ${l.label}`).join(", ")} to do` : words;
          const now = date === today;
          const mark = stripMark(date, picked, today);
          const number = (
            <Text
              style={[
                styles.stripNum,
                themed.secondary,
                mark.selected || mark.today ? [styles.stripNumMarked, themed.ink] : null,
              ]}
              tabular
              testID={`tile-date-${date}`}
            >
              {Number(date.slice(8, 10))}
            </Text>
          );
          return (
            <Pressable
              key={date}
              accessibilityRole="button"
              accessibilityLabel={`${now ? String(node.today) : weekday(date)} ${Number(date.slice(8, 10))}: ${said}`}
              accessibilityState={{ selected: date === picked }}
              onPress={() => tap(date)}
              style={styles.stripDay}
              testID={`tile-${date}`}
            >
              {({ pressed }) => (
                // Round 97: the day picked is one grey box round its weekday and number; a press shows the box it
                // will become.
                <View
                  style={[styles.stripBox, mark.selected || pressed ? themed.surface : null]}
                  testID={`tile-mark-${date}`}
                >
                  <Text style={[styles.stripWd, themed.secondary, now ? [styles.stripWdNow, themed.ink] : null]}>
                    {SHORT(date)}
                  </Text>
                  <View style={styles.stripN}>
                    {mark.today ? (
                      <Underline {...STRIP_DATE} {...TODAY_LINE} color={t.ink.ink} testID={`tile-today-${date}`}>
                        {number}
                      </Underline>
                    ) : (
                      number
                    )}
                  </View>
                </View>
              )}
            </Pressable>
          );
        })}
      </View>
    </CapTextScale>
  );
}

function WeekTiles({ node }: BlockProps) {
  const scope = useBound(node);
  const { config, today, slug } = useTree();
  const day = useDayLook();
  const t = useTheme();
  const themed = useThemedStyles(makeThemed);
  const [stored, setPick] = useStateValue(String(node.pick));
  const [open, setOpen] = useStateValue(String(node.show));
  const [set, setSet] = useSetShown(node.set);
  const forget = useForgetKept();
  // On the page (v70) the tiles are grey and their counts the darker grey; on a card's grey, white.
  const onCard = useContext(OnCardContext);
  const quiet = onCard ? themed.ink3 : themed.secondary;
  const from = (scope.page as { from?: string } | undefined)?.from;
  if (!from) return null;
  // A template's small phone: no room for today's badge, and its counts set smaller.
  const small = !slug;
  const lists = listsIn(node);
  const picked = set ? null : pickedDay(stored, String(node.pick), scope, config, today);
  const tap = (date: string) => {
    if (set) {
      forget();
      setSet(null);
      setPick(date);
      setOpen(true);
      return;
    }
    if (date === picked) {
      setOpen(!open);
      return;
    }
    setPick(date);
    setOpen(true);
  };
  const cells = Array.from({ length: 7 }, (_, k) => {
    const date = addDays(from, k);
    const days = listsOn(lists, scope, date);
    const { left, rest } = tileCounts(days, config.doneField);
    const now = date === today;
    const on = date === picked;
    const total = left.reduce((n, l) => n + l.n, 0);
    const words = rest === "free" ? String(node.free) : rest === "allDone" ? String(node.allDone) : "";
    const said = left.length ? `${left.map((l) => `${l.n} ${l.label}`).join(", ")} to do` : words;
    return (
      <Pressable
        key={date}
        accessibilityRole="button"
        accessibilityLabel={`${now ? String(node.today) : weekday(date)} ${Number(date.slice(8, 10))}: ${said}`}
        accessibilityState={{ selected: on }}
        onPress={() => tap(date)}
        style={[
          styles.cell,
          onCard ? themed.bg : themed.surface,
          small ? styles.cellSmall : null,
          on ? { backgroundColor: day.picked } : null,
        ]}
        testID={`tile-${date}`}
      >
        <View>
          <Text
            style={[styles.date, themed.ink, small ? styles.dateSmall : null, now ? { color: day.todayInk } : null]}
            tabular
            testID={`tile-date-${date}`}
          >
            {Number(date.slice(8, 10))}
          </Text>
          <Text
            style={[
              styles.day,
              themed.ink2,
              small ? styles.daySmall : null,
              now ? [styles.now, { color: day.todayInk }] : null,
            ]}
          >
            {now ? String(node.today) : SHORT(date)}
          </Text>
        </View>
        {left.map((l) => (
          <View key={l.label} style={[styles.count, small ? styles.countSmall : null]}>
            <Text style={[styles.n, quiet, small ? styles.nSmall : null, on ? { color: day.todayInk } : null]} tabular>
              {l.n}
            </Text>
            <Text
              style={[styles.word, quiet, small ? styles.wordSmall : null, on ? { color: day.todayInk } : null]}
              numberOfLines={1}
            >
              {l.label}
            </Text>
          </View>
        ))}
        {words ? (
          <View
            style={styles.tick}
            accessible
            accessibilityRole="image"
            accessibilityLabel={words}
            testID={`tile-${rest}`}
          >
            <TickGlyph color={rest === "allDone" ? day.today : t.ink.ink3} />
          </View>
        ) : null}
        {now && total > 0 && !small ? (
          <View
            style={[styles.badge, themed.badgeRing, { backgroundColor: day.today }]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <Text style={[styles.badgeN, themed.onAccent]} tabular testID="tile-today-badge">
              {total}
            </Text>
          </View>
        ) : null}
      </Pressable>
    );
  });
  return (
    <CapTextScale max={1.3}>
      <View style={styles.table} testID={node.id}>
        <View style={styles.row}>{cells.slice(0, 4)}</View>
        <View style={styles.row}>
          {cells.slice(4)}
          <View style={styles.spacer} />
        </View>
      </View>
      {node.dots ? <WeekDots monday={from} color={day.today} off={t.ink.lineStrong} /> : null}
    </CapTextScale>
  );
}

/** A dot for each week of the week's month, a week being its Thursday's month's; the week on show a longer dash. */
function WeekDots({ monday, color, off }: { monday: string; color: string; off: string }) {
  const { index, count, month } = weekOfMonth(monday);
  return (
    <View
      style={styles.dots}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Week ${index + 1} of ${count} in ${month}`}
      testID="week-dots"
    >
      {Array.from({ length: count }, (_, k) => (
        <View
          key={k}
          style={[
            styles.dot,
            { backgroundColor: off },
            k === index ? [styles.dotOn, { backgroundColor: color }] : null,
          ]}
        />
      ))}
    </View>
  );
}

/** Between the tiles, across and down (`.wk-tbl`'s gap). */
const GAP = 6;

const styles = StyleSheet.create({
  // `.wk-strip`: seven equal columns. Round 97 `.ws`: a box 46 wide in its column, 10 above and below, 4 between the
  // weekday and the date, radius 10 (64 tall, as before); the picked day's is grey (`--surface`).
  strip: { flexDirection: "row", marginTop: 12, marginBottom: 2 },
  stripDay: { flex: 1, alignItems: "center" },
  stripBox: {
    width: 46,
    alignItems: "center",
    gap: 4,
    paddingVertical: 10,
    borderRadius: 10,
    borderCurve: "continuous",
  },
  stripWd: { fontFamily: FONTS.medium, fontSize: 13, lineHeight: 16 },
  stripWdNow: { fontFamily: FONTS.semibold },
  // `.ws-n` (round 97): 24 tall, no disc of its own.
  stripN: { height: 24, alignItems: "center", justifyContent: "center" },
  stripNum: { fontFamily: FONTS.medium, ...STRIP_DATE },
  stripNumMarked: { fontFamily: FONTS.semibold },
  // `.wk-page`: 12 under the header, 2 above what follows.
  table: { gap: GAP, marginTop: 12, marginBottom: 2 },
  row: { flexDirection: "row", gap: GAP },
  // A quarter of the row less its gaps each, so every column is the same width whatever it draws.
  cell: {
    flex: 1,
    minWidth: 0,
    minHeight: 88,
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 7,
    borderRadius: 12,
    borderCurve: "continuous",
  },
  // Under Thursday, nothing: room only, so Friday to Sunday keep the columns above them.
  spacer: { flex: 1 },
  // The template's phone: a cell is 65 wide there, so its sides come in.
  cellSmall: { paddingHorizontal: 5 },
  // `.wt .wdn`: the date at 22/26 semibold; `.wt .wn`: the weekday at 13/16 under it. The small phone's are smaller.
  date: { fontFamily: FONTS.semibold, fontSize: 22, lineHeight: 26 },
  dateSmall: { fontSize: 15, lineHeight: 18 },
  day: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 16 },
  daySmall: { fontSize: 10, lineHeight: 12 },
  now: { fontFamily: FONTS.medium },
  count: { flexDirection: "row", alignItems: "baseline", gap: 4, minWidth: 0 },
  countSmall: { gap: 2 },
  n: { fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 18 },
  nSmall: { fontSize: 13 },
  word: { flexShrink: 1, fontFamily: FONTS.regular, fontSize: 12, lineHeight: 18 },
  wordSmall: { fontSize: 10 },
  // `.alldone`: a 24 pt box, centred in what's left of the tile under the day's name, with no gap over it.
  tick: { flex: 1, marginTop: -6, alignSelf: "center", alignItems: "center", justifyContent: "center", minHeight: 24 },
  // `.nbadge`: 20 high on the tile's top-right corner, 6 out, ringed 2 pt in the card's grey; white on the app's colour.
  badge: {
    position: "absolute",
    top: -6,
    right: -6,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeN: { fontFamily: FONTS.semibold, fontSize: 11, lineHeight: 20 },
  // `.wk-dots`: 10 under the tiles, 6 apart; a dot 6 round in the strong line's grey, the week on show 16 long.
  dots: { flexDirection: "row", justifyContent: "center", gap: 6, marginTop: 10 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  dotOn: { width: 16 },
});

// Colour only, one set per scheme (useThemedStyles). A tile is the page's colour on a card's grey and the card's grey on
// the page (`.card.week .wt`); its counts in the icons' grey on the page colour, in `--ink-3` on the grey (4.9:1). The
// strip's pressed circle takes `--surface-2`; today's badge is ringed in the card's grey (`.nbadge`), its number white
// on the app's colour, To-do's dark brown on dark's light peach (as the board's ticks there, pass 3).
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    ink: { color: t.ink.ink },
    ink2: { color: t.ink.ink2 },
    ink3: { color: t.ink.ink3 },
    secondary: { color: t.secondaryText },
    bg: { backgroundColor: t.ink.bg },
    surface: { backgroundColor: t.ink.surface },
    badgeRing: { boxShadow: `0 0 0 2px ${t.ink.surface}` },
    onAccent: { color: t.dark ? TODO_POSTER.ink : COLORS.accentInk },
  });
