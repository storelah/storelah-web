// `dayCards`: what's on the date picked (`poc.html` calSummary, calItemCard). A white card per item, opening in place to
// its details, one at a time. Then `Spent ›`, which goes to the day on Daily spending, or "Nothing spent".
import { useContext, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { formatValue, resolve } from "@storelah/shared/blocks/bind";
import { dayWord, type MonthDay } from "@storelah/shared/money/ymd";

import { Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT } from "@/ui/tokens";

import { useBound, useStateValue, useTree, type BlockProps } from "./bind";
import { editedWord, fullDate, type Day, type DayItem } from "./days";
import { HiddenBar } from "./hiddenBar";
import { ChevronDownGlyph, ChevronRightGlyph, Sign } from "./icons";
import { PagerStepContext } from "./pager";

const AFTER_LAYOUT_MS = 60;

/** An item's details, as its card opens to them. */
export function itemDetails(item: DayItem, date: string): [string, string][] {
  if (item.type === "out") {
    const rows: [string, string][] = [
      ["On", `Every ${dayWord(item.day as MonthDay)}`],
      ["From", item.from ? fullDate(item.from) : ""],
      ["Until", item.until ? fullDate(item.until) : "Ongoing"],
    ];
    return item.expected ? [...rows, ["Status", "Expected"]] : rows;
  }
  if (item.expected) {
    const on = (item.day ?? Number((item.natural ?? date).slice(8, 10))) as MonthDay;
    return [
      ["Date", fullDate(date)],
      ["Repeats", `Every ${dayWord(on)}`],
      ["Status", "Expected"],
    ];
  }
  const about = item.about;
  const rows: [string, string][] = [["Date", fullDate(date)]];
  if (about?.repeats !== undefined) rows.push(["Repeats", `Every ${dayWord(about.repeats)}`]);
  if (about?.addedTo) rows.push(["Added to", about.addedTo]);
  if (about) rows.push(["Added by", about.by === "app" ? "The app" : "You"]);
  if (about?.edited) rows.push(["Last edited", editedWord(about.edited)]);
  return rows;
}

function ItemCard({
  item,
  date,
  open,
  onToggle,
  shown,
}: {
  item: DayItem;
  date: string;
  open: boolean;
  onToggle: () => void;
  shown: boolean;
}) {
  const out = item.type === "out";
  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={onToggle}
        style={styles.head}
        testID={`day-item-${item.what}`}
      >
        <Text style={styles.name} numberOfLines={1}>
          {item.what}
          {out ? <Text style={styles.small}>{"  "}Commitment</Text> : null}
        </Text>
        <View style={styles.right}>
          <View style={styles.amount}>
            <Sign tone={out ? "commit" : "in"} plus={!out && item.amount > 0} size={18} />
            {out || shown ? (
              <Text style={styles.words} tabular>
                {formatValue(Math.abs(item.amount), "rmShort")}
              </Text>
            ) : (
              <>
                <Text style={styles.words}>RM</Text>
                <HiddenBar size="small" />
              </>
            )}
          </View>
          <View style={open ? styles.flipped : null}>
            <ChevronDownGlyph color={COLORS.ink3} />
          </View>
        </View>
      </Pressable>
      {open ? (
        <View style={styles.more} testID={`day-item-${item.what}-more`}>
          {itemDetails(item, date).map(([a, b]) => (
            <View key={a} style={styles.detail}>
              <Text style={styles.detailName}>{a}</Text>
              <Text style={styles.detailValue} tabular>
                {b}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function DayCardsBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const { run, showFoot } = useTree();
  const pager = useContext(PagerStepContext);
  const [pick] = useStateValue(node.pick as string);
  const [shown] = useStateValue(node.hiddenUnless as string | undefined);
  const [open, setOpen] = useState<string | null>(null);
  const days = (resolve(String(node.days), scope) as Day[] | undefined) ?? [];
  const day = days.find((d) => d.date === pick);
  if (!day) return null;
  const items = day.items ?? [];
  const hasCome = day.limit !== null;
  const toggle = (key: string) => {
    if (open === key) {
      setOpen(null);
      return;
    }
    setOpen(key);
    setTimeout(() => showFoot(pager?.growth() ?? 0), AFTER_LAYOUT_MS);
  };
  const empty = String(node.empty ?? "");
  return (
    <View style={styles.list} testID={node.id}>
      {items.map((item, k) => {
        const key = `${day.date}:${k}`;
        return (
          <ItemCard
            key={key}
            item={item}
            date={day.date}
            open={open === key}
            onToggle={() => toggle(key)}
            shown={!!shown || !node.hiddenUnless}
          />
        );
      })}
      {hasCome && day.spent > 0 ? (
        <View style={styles.card}>
          <Pressable
            accessibilityRole="button"
            onPress={() => run(node.spentTap, { ...scope, item: day })}
            style={styles.head}
            testID="day-spent"
          >
            <Text style={styles.words}>{String(node.spentLabel ?? "")}</Text>
            <View style={styles.right}>
              <View style={styles.amount}>
                <Sign tone="spend" plus={false} size={18} />
                <Text style={styles.words} tabular>
                  {formatValue(day.spent, "rmShort")}
                </Text>
              </View>
              <ChevronRightGlyph size={18} color={COLORS.ink3} />
            </View>
          </Pressable>
        </View>
      ) : null}
      {hasCome && day.spent <= 0 && empty ? (
        <Text style={styles.quiet} testID="day-nothing">
          {day.when === "today" ? `${empty} yet` : empty}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 6 },
  card: { backgroundColor: COLORS.bg, borderRadius: 12, borderCurve: "continuous" },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    minHeight: 44,
    paddingLeft: 14,
    paddingRight: 10,
  },
  name: { flexShrink: 1, fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22, color: COLORS.ink },
  small: { fontFamily: FONTS.regular, fontSize: 14, color: SECONDARY_TEXT },
  words: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22, color: COLORS.ink },
  right: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 },
  amount: { flexDirection: "row", alignItems: "center", gap: 6 },
  flipped: { transform: [{ rotate: "180deg" }] },
  more: {
    gap: 4,
    marginHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
  },
  detail: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  detailName: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20, color: SECONDARY_TEXT },
  detailValue: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20, color: COLORS.ink },
  quiet: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18, color: SECONDARY_TEXT },
});
