// Groups as horizontal bars: each its label, its amount and a grey share on one line, and a bar under them as long as
// its ratio (to the largest group).
import { StyleSheet, View } from "react-native";

import { Text } from "@/ui/Text";
import { GLANCE_TEXT, TEXT, WIDGET } from "@/ui/tokens";

import { EmptyLine } from "./EmptyLine";
import { ProgressBar } from "./ProgressBar";

export type CategoryBar = { label: string; amount: string; share: string; ratio: number };

export function CategoryBars({ items, emptyText, testID }: { items: CategoryBar[]; emptyText?: string; testID?: string }) {
  if (items.length === 0) return <EmptyLine text={emptyText} />;
  return (
    <View testID={testID ?? "category-bars"}>
      {items.map((it, i) => (
        <View
          key={`${it.label}-${i}`}
          style={styles.item}
          accessible
          accessibilityLabel={`${it.label}, ${it.amount}, ${it.share}`}
          testID={`category-${i}`}
        >
          <View style={styles.line}>
            <Text style={[GLANCE_TEXT.line, styles.label]} numberOfLines={1}>
              {it.label}
            </Text>
            <Text tabular style={TEXT.label} numberOfLines={1}>
              {it.amount}
            </Text>
            <Text tabular tone="ink3" style={[GLANCE_TEXT.line, styles.share]} numberOfLines={1}>
              {it.share}
            </Text>
          </View>
          <View style={styles.bar}>
            <ProgressBar value={it.ratio} max={1} />
          </View>
        </View>
      ))}
    </View>
  );
}

const C = WIDGET.category;
const styles = StyleSheet.create({
  item: { paddingTop: C.padTop, paddingBottom: C.padBottom },
  line: { flexDirection: "row", alignItems: "center" },
  label: { flex: 1, minWidth: 0 },
  share: { width: C.shareWidth, textAlign: "right" },
  bar: { marginTop: C.barGap },
});
