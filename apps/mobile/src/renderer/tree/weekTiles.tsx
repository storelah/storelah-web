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
// Nothing picked is today, on the week that holds it; a tap on another day picks it and opens its list (`show`), on the
// picked one folds or opens it. While the summary shows a set in the fold (`set`), no day is picked, and a tap on a day
// goes back to it, open.
import { useContext } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { weekOfMonth } from "@storelah/shared/blocks/pages";
import { addDays } from "@storelah/shared/money/ymd";

import { CapTextScale, Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT } from "@/ui/tokens";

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

export function WeekTilesBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const { config, today, slug } = useTree();
  const day = useDayLook();
  const [stored, setPick] = useStateValue(String(node.pick));
  const [open, setOpen] = useStateValue(String(node.show));
  const [set, setSet] = useSetShown(node.set);
  const forget = useForgetKept();
  // On the page (v70) the tiles are grey and their counts the darker grey; on a card's grey, white.
  const onCard = useContext(OnCardContext);
  const quiet = onCard ? null : styles.quietOnGrey;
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
          onCard ? null : styles.cellOnPage,
          small ? styles.cellSmall : null,
          on ? { backgroundColor: day.picked } : null,
        ]}
        testID={`tile-${date}`}
      >
        <View>
          <Text
            style={[styles.date, small ? styles.dateSmall : null, now ? { color: day.todayInk } : null]}
            tabular
            testID={`tile-date-${date}`}
          >
            {Number(date.slice(8, 10))}
          </Text>
          <Text
            style={[styles.day, small ? styles.daySmall : null, now ? [styles.now, { color: day.todayInk }] : null]}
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
            <TickGlyph color={rest === "allDone" ? day.today : COLORS.ink3} />
          </View>
        ) : null}
        {now && total > 0 && !small ? (
          <View
            style={[styles.badge, { backgroundColor: day.today }]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <Text style={styles.badgeN} tabular testID="tile-today-badge">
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
      {node.dots ? <WeekDots monday={from} color={day.today} /> : null}
    </CapTextScale>
  );
}

/** A dot for each week of the week's month, a week being its Thursday's month's; the week on show a longer dash. */
function WeekDots({ monday, color }: { monday: string; color: string }) {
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
        <View key={k} style={[styles.dot, k === index ? [styles.dotOn, { backgroundColor: color }] : null]} />
      ))}
    </View>
  );
}

/** Between the tiles, across and down (`.wk-tbl`'s gap). */
const GAP = 6;

const styles = StyleSheet.create({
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
    backgroundColor: COLORS.bg,
  },
  // `.card.week .wt`: on the page, the tiles take the grey a card had.
  cellOnPage: { backgroundColor: COLORS.surface },
  // `.card.week .wt:not(.on) .tl`: a day's counts on a grey tile, 4.9:1.
  quietOnGrey: { color: SECONDARY_TEXT },
  // Under Thursday, nothing: room only, so Friday to Sunday keep the columns above them.
  spacer: { flex: 1 },
  // The template's phone: a cell is 65 wide there, so its sides come in.
  cellSmall: { paddingHorizontal: 5 },
  // `.wt .wdn`: the date at 22/26 semibold; `.wt .wn`: the weekday at 13/16 under it. The small phone's are smaller.
  date: { fontFamily: FONTS.semibold, fontSize: 22, lineHeight: 26, color: COLORS.ink },
  dateSmall: { fontSize: 15, lineHeight: 18 },
  day: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 16, color: COLORS.ink2 },
  daySmall: { fontSize: 10, lineHeight: 12 },
  now: { fontFamily: FONTS.medium },
  count: { flexDirection: "row", alignItems: "baseline", gap: 4, minWidth: 0 },
  countSmall: { gap: 2 },
  n: { fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 18, color: COLORS.ink3 },
  nSmall: { fontSize: 13 },
  word: { flexShrink: 1, fontFamily: FONTS.regular, fontSize: 12, lineHeight: 18, color: COLORS.ink3 },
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
    boxShadow: `0 0 0 2px ${COLORS.surface}`,
  },
  badgeN: { fontFamily: FONTS.semibold, fontSize: 11, lineHeight: 20, color: COLORS.accentInk },
  // `.wk-dots`: 10 under the tiles, 6 apart; a dot 6 round in the strong line's grey, the week on show 16 long.
  dots: { flexDirection: "row", justifyContent: "center", gap: 6, marginTop: 10 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: COLORS.lineStrong },
  dotOn: { width: 16 },
});
