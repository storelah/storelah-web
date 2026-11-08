// `weekTiles`: the page's week as one white table on the card, four a row, Monday first, the eighth cell blank so the
// table is a rectangle (`poc.html` tdWeekTiles, `.wk-tbl`, `.wt`). Its cells touch, each drawing its own 1 pt hairline
// on its right and bottom, and only the table's outer corners are round. Each day: its short name ("Today" in the app's
// ink on today's), then each list with to-dos still to do that day, how many in the list's ink and its word, else
// "Free" (nothing that day) or "All done". Today also has a red badge of how many are still to do in its top-right
// corner, level with its name (not on a template's small phone, which has no room for it). The day picked takes a soft
// fill of the app's colour. Nothing picked is today, on the week that holds it; a tap on another day picks it and opens
// its list (`show`), on the picked one folds or opens it. While the summary shows a set in the fold (`set`), no day is
// picked, and a tap on a day goes back to it, open.
import { Pressable, StyleSheet, View } from "react-native";

import { addDays } from "@storelah/shared/money/ymd";

import { useGlance } from "@/renderer/glance";
import { CapTextScale, Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT, useLook } from "@/ui/tokens";

import { useBound, useStateValue, useTree, type BlockProps } from "./bind";
import { useDayLook, toneColor } from "./look";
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

/**
 * The summary's set shown in the week's fold, on the app page only: Home and a template's phone show their day as
 * always. Null while none is.
 */
export function useSetShown(name: unknown): [string | null, (value: string | null) => void] {
  const { slug } = useTree();
  const home = useGlance();
  const [stored, set] = useStateValue(typeof name === "string" ? name : undefined);
  const shown = !home && !!slug && typeof stored === "string" ? stored : null;
  return [shown, set];
}

export function WeekTilesBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const { config, today, slug } = useTree();
  const look = useLook();
  const day = useDayLook();
  const [stored, setPick] = useStateValue(String(node.pick));
  const [open, setOpen] = useStateValue(String(node.show));
  const [set, setSet] = useSetShown(node.set);
  const from = (scope.page as { from?: string } | undefined)?.from;
  if (!from) return null;
  // A template's small phone: no room for today's badge, and its counts set smaller.
  const small = !slug;
  const lists = listsIn(node);
  const picked = set ? null : pickedDay(stored, String(node.pick), scope, config, today);
  const tap = (date: string) => {
    if (set) {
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
          small ? styles.cellSmall : null,
          k % 4 === 3 ? null : styles.right,
          k < 4 ? styles.bottom : null,
          on ? { backgroundColor: day.picked } : null,
        ]}
        testID={`tile-${date}`}
      >
        <Text style={[styles.day, now ? { color: day.todayInk } : null]}>{now ? String(node.today) : SHORT(date)}</Text>
        {left.map((l) => (
          <View key={l.label} style={[styles.count, small ? styles.countSmall : null]}>
            <Text style={[styles.n, small ? styles.nSmall : null, { color: toneColor(l.tone, look) }]} tabular>
              {l.n}
            </Text>
            <Text style={[styles.word, small ? styles.wordSmall : null]} numberOfLines={1}>
              {l.label}
            </Text>
          </View>
        ))}
        {words ? <Text style={styles.rest}>{words}</Text> : null}
        {now && total > 0 && !small ? (
          <View style={styles.badge} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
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
          <View style={styles.blank} />
        </View>
      </View>
    </CapTextScale>
  );
}

const styles = StyleSheet.create({
  // `.wk-page`: 12 under the header, 2 above what follows. `.wk-tbl`: white, round at its outer corners only.
  table: {
    marginTop: 12,
    marginBottom: 2,
    borderRadius: 12,
    borderCurve: "continuous",
    overflow: "hidden",
    backgroundColor: COLORS.bg,
  },
  row: { flexDirection: "row" },
  // A quarter of the table each, its border inside it, so every column is the same width whatever it draws.
  cell: {
    width: "25%",
    minHeight: 88,
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 7,
    borderColor: COLORS.line,
    backgroundColor: COLORS.bg,
  },
  // The template's phone: a cell is 65 wide there, so its sides come in.
  cellSmall: { paddingHorizontal: 5 },
  right: { borderRightWidth: 1 },
  bottom: { borderBottomWidth: 1 },
  // The eighth cell: as wide as a day, blank.
  blank: { width: "25%", backgroundColor: COLORS.bg },
  day: { fontFamily: FONTS.semibold, fontSize: 14, lineHeight: 18, color: COLORS.ink },
  count: { flexDirection: "row", alignItems: "baseline", gap: 4, minWidth: 0 },
  countSmall: { gap: 2 },
  n: { fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 18 },
  nSmall: { fontSize: 13 },
  word: { flexShrink: 1, fontFamily: FONTS.regular, fontSize: 12, lineHeight: 18, color: COLORS.ink2 },
  wordSmall: { fontSize: 10 },
  rest: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 18, color: SECONDARY_TEXT },
  // `.nbadge`: 18 high on the cell's 9 pt top, level with the day's line, 5 clear of its right line; white on red.
  badge: {
    position: "absolute",
    top: 9,
    right: 5,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.over,
  },
  badgeN: { fontFamily: FONTS.semibold, fontSize: 11, lineHeight: 18, color: COLORS.accentInk },
});
