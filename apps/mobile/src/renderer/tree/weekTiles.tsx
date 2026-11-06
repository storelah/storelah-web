// `weekTiles`: the page's week as seven white tiles on the card, four a row, Monday first, the eighth place empty
// (`poc.html` tdWeekTiles, `.wt`). Each tile: its short day ("Today" in blue on today's), then each list with to-dos
// still to do that day, how many in the list's ink and its word, else "Free" (nothing that day) or "All done". The tile
// picked takes a soft blue fill. Nothing picked is today, on the week that holds it; a tap on another tile picks it and
// opens its list (`show`), on the picked one folds or opens it.
import { Pressable, StyleSheet, View } from "react-native";

import { addDays } from "@storelah/shared/money/ymd";

import { CapTextScale, Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT } from "@/ui/tokens";

import { useBound, useStateValue, useTree, type BlockProps } from "./bind";
import { DAY_LOOK, toneColor } from "./look";
import { isDone, listsIn, listsOn, pickedDay, weekday, type ListDay } from "./todo";

const SHORT = (date: string) => weekday(date).slice(0, 3);

/** How many of each list are still to do, or why none are: what a tile says, and what VoiceOver reads for it. */
export function tileCounts(days: readonly ListDay[], doneField: string | undefined) {
  const left = days
    .map((d) => ({ label: d.list.label, tone: d.list.tone, n: d.rows.filter((r) => !isDone(r, doneField)).length }))
    .filter((l) => l.n > 0);
  const any = days.some((d) => d.count > 0);
  return { left, rest: left.length ? null : any ? "allDone" : "free" } as const;
}

export function WeekTilesBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const { config, today } = useTree();
  const [stored, setPick] = useStateValue(String(node.pick));
  const [open, setOpen] = useStateValue(String(node.show));
  const from = (scope.page as { from?: string } | undefined)?.from;
  if (!from) return null;
  const lists = listsIn(node);
  const picked = pickedDay(stored, String(node.pick), scope, config, today);
  const tap = (date: string) => {
    if (date === picked) {
      setOpen(!open);
      return;
    }
    setPick(date);
    setOpen(true);
  };
  const tiles = Array.from({ length: 7 }, (_, k) => {
    const date = addDays(from, k);
    const { left, rest } = tileCounts(listsOn(lists, scope, date), config.doneField);
    const now = date === today;
    const on = date === picked;
    const words = rest === "free" ? String(node.free) : rest === "allDone" ? String(node.allDone) : "";
    const said = left.length ? `${left.map((l) => `${l.n} ${l.label}`).join(", ")} to do` : words;
    return (
      <Pressable
        key={date}
        accessibilityRole="button"
        accessibilityLabel={`${now ? String(node.today) : weekday(date)} ${Number(date.slice(8, 10))}: ${said}`}
        accessibilityState={{ selected: on }}
        onPress={() => tap(date)}
        style={[styles.tile, on ? styles.on : null]}
        testID={`tile-${date}`}
      >
        <Text style={[styles.day, now ? styles.today : null]}>{now ? String(node.today) : SHORT(date)}</Text>
        {left.map((l) => (
          <View key={l.label} style={styles.count}>
            <Text style={[styles.n, { color: toneColor(l.tone) }]} tabular>
              {l.n}
            </Text>
            <Text style={styles.word} numberOfLines={1}>
              {l.label}
            </Text>
          </View>
        ))}
        {words ? <Text style={styles.rest}>{words}</Text> : null}
      </Pressable>
    );
  });
  return (
    <CapTextScale max={1.3}>
      <View style={styles.grid} testID={node.id}>
        <View style={styles.row}>{tiles.slice(0, 4)}</View>
        <View style={styles.row}>
          {tiles.slice(4)}
          <View style={styles.gap} />
        </View>
      </View>
    </CapTextScale>
  );
}

const styles = StyleSheet.create({
  // `.wk-page`: 12 under the header, 2 above what follows.
  grid: { gap: 6, marginTop: 12, marginBottom: 2 },
  row: { flexDirection: "row", gap: 6 },
  tile: {
    flex: 1,
    minWidth: 0,
    minHeight: 88,
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderCurve: "continuous",
    backgroundColor: COLORS.bg,
  },
  on: { backgroundColor: DAY_LOOK.picked },
  // The eighth place: as wide as a tile, its padding too.
  gap: { flex: 1, paddingHorizontal: 8 },
  day: { fontFamily: FONTS.semibold, fontSize: 14, lineHeight: 18, color: COLORS.ink },
  today: { color: DAY_LOOK.today },
  count: { flexDirection: "row", alignItems: "baseline", gap: 4, minWidth: 0 },
  n: { fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 18 },
  word: { flexShrink: 1, fontFamily: FONTS.regular, fontSize: 12, lineHeight: 18, color: COLORS.ink2 },
  rest: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 18, color: SECONDARY_TEXT },
});
