// `dayList`: the day the week's tiles picked, under a hairline (`poc.html` tdDayList, `.wk-day`): "Today 15th Nov" or
// "Tuesday 10th Nov" with a chevron that folds its list, then each list's to-dos that day under its name, or "Nothing
// planned". Nothing picked is today, on the week that holds it; another week shows no day until a tile is tapped.
import { Pressable, StyleSheet, View } from "react-native";

import { dayWord, monthShort } from "@storelah/shared/money/ymd";

import { Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT } from "@/ui/tokens";

import { useBound, useStateValue, useTree, type BlockProps } from "./bind";
import { ChevronDownGlyph } from "./icons";
import { listsIn, listsOn, pickedDay, TodoRows, weekday } from "./todo";

export function DayListBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const { config, today } = useTree();
  const [stored] = useStateValue(String(node.pick));
  const [open, setOpen] = useStateValue(String(node.show));
  const day = pickedDay(stored, String(node.pick), scope, config, today);
  if (!day) return null;
  const days = listsOn(listsIn(node), scope, day);
  const name = day === today ? String(node.today) : weekday(day);
  const date = `${dayWord(Number(day.slice(8, 10)))} ${monthShort(day)}`;
  return (
    <View style={styles.day} testID={node.id}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${name} ${date}`}
        accessibilityState={{ expanded: !!open }}
        onPress={() => setOpen(!open)}
        style={styles.head}
        testID={`${node.id}-head`}
      >
        <View style={styles.name}>
          <Text style={styles.weekday} accessibilityRole="header">
            {name}
          </Text>
          <Text style={styles.date}>{date}</Text>
        </View>
        <View style={open ? styles.flipped : null}>
          <ChevronDownGlyph color={COLORS.ink3} />
        </View>
      </Pressable>
      {open ? (
        <View style={styles.body} testID={`${node.id}-list`}>
          {days.some((d) => d.rows.length > 0) ? (
            <TodoRows node={node} days={days} scope={scope} named padded />
          ) : (
            <Text style={styles.none}>{String(node.empty)}</Text>
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  day: { marginTop: 12, borderTopWidth: 1, borderTopColor: COLORS.line },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 52 },
  name: { flexShrink: 1, flexDirection: "row", alignItems: "baseline", gap: 8 },
  weekday: { fontFamily: FONTS.medium, fontSize: 17, lineHeight: 22, color: COLORS.ink },
  date: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18, color: SECONDARY_TEXT },
  flipped: { transform: [{ rotate: "180deg" }] },
  body: { paddingBottom: 6 },
  none: {
    paddingTop: 4,
    paddingBottom: 10,
    fontFamily: FONTS.regular,
    fontSize: 18,
    lineHeight: 24,
    color: SECONDARY_TEXT,
  },
});
