// `listCards`: the month's picked date under its grid (`poc.html` tdCalSummary, tdCalCard): "**15th November** to-dos",
// then a white card per list with to-dos that day, its name and how many are still to do on its badge, or "All done",
// opening in place into its rows, one card at a time. "Nothing planned" when the date has none. Nothing shows until a
// date is tapped.
import { useContext, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT } from "@/ui/tokens";

import { useBound, useStateValue, useTree, type BlockProps } from "./bind";
import { DayHead } from "./dayCards";
import { ChevronDownGlyph } from "./icons";
import { ListBadge } from "./monthGrid";
import { PagerStepContext } from "./pager";
import { UNDER_GRID } from "./payCalendar";
import { isDone, listsIn, listsOn, pickedDay, TodoRows, type ListDay } from "./todo";

const AFTER_LAYOUT_MS = 60;

export function ListCardsBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const { config } = useTree();
  const [stored] = useStateValue(String(node.pick));
  const day = pickedDay(stored, String(node.pick), scope, config, null);
  // A date picked again opens with its cards closed, so each pick draws them afresh.
  return day ? <DayCards key={day} node={node} day={day} /> : null;
}

function DayCards({ node, day }: BlockProps & { day: string }) {
  const scope = useBound(node);
  const { config, showFoot } = useTree();
  const pager = useContext(PagerStepContext);
  const [open, setOpen] = useState<string | null>(null);
  const days = listsOn(listsIn(node), scope, day).filter((d) => d.rows.length > 0);
  const toggle = (label: string) => {
    if (open === label) {
      setOpen(null);
      return;
    }
    setOpen(label);
    setTimeout(() => showFoot(pager?.growth() ?? 0), AFTER_LAYOUT_MS);
  };
  return (
    <View style={styles.list} testID={node.id}>
      <DayHead text={String(node.head)} scope={{ ...scope, item: { date: day } }} />
      {days.length ? (
        days.map((d) => (
          <ListCard
            key={d.list.label}
            node={node}
            day={d}
            doneField={config.doneField}
            open={open === d.list.label}
            onToggle={() => toggle(d.list.label)}
          />
        ))
      ) : (
        <Text style={styles.quiet} testID={`${node.id}-empty`}>
          {String(node.empty)}
        </Text>
      )}
    </View>
  );
}

function ListCard({
  node,
  day,
  doneField,
  open,
  onToggle,
}: BlockProps & { day: ListDay; doneField: string | undefined; open: boolean; onToggle: () => void }) {
  const scope = useBound(node);
  const left = day.rows.filter((r) => !isDone(r, doneField)).length;
  const { label, tone } = day.list;
  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${left ? `${left} ${String(node.left)}` : String(node.allDone)}`}
        accessibilityState={{ expanded: open }}
        onPress={onToggle}
        style={styles.head}
        testID={`${node.id}-${label}`}
      >
        <Text style={styles.name} numberOfLines={1}>
          {label}
        </Text>
        <View style={styles.right}>
          <View style={styles.amount}>
            {left ? <ListBadge tone={tone} n={left} ground={COLORS.bg} big /> : null}
            <Text style={styles.words}>{left ? String(node.left) : String(node.allDone)}</Text>
          </View>
          <View style={open ? styles.flipped : null}>
            <ChevronDownGlyph color={COLORS.ink3} />
          </View>
        </View>
      </Pressable>
      {open ? (
        <View style={styles.rows} testID={`${node.id}-${label}-rows`}>
          <TodoRows node={node} days={[day]} scope={scope} named={false} padded={false} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { ...UNDER_GRID, gap: 6 },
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
  right: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 },
  amount: { flexDirection: "row", alignItems: "center", gap: 6 },
  words: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22, color: COLORS.ink },
  flipped: { transform: [{ rotate: "180deg" }] },
  rows: { marginHorizontal: 14, paddingBottom: 2, borderTopWidth: 1, borderTopColor: COLORS.line },
  quiet: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18, color: SECONDARY_TEXT },
});
