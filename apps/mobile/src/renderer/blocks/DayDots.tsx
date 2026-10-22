// A week as a row of day circles: a day with an entry filled in ink with a white check, any other day a grey ring.
// Each day's label sits under its circle, today's in ink.
import { StyleSheet, View } from "react-native";

import { Icon } from "@/ui/Icon";
import { Text } from "@/ui/Text";
import { TEXT, useInk, WIDGET } from "@/ui/tokens";

import { EmptyLine } from "./EmptyLine";

export type DayDot = { label: string; done: boolean; today: boolean };

export function DayDots({ days, size = WIDGET.dots.size, testID }: { days: DayDot[]; size?: number; testID?: string }) {
  const ink = useInk();
  if (days.length === 0) return <EmptyLine />;
  return (
    <View style={styles.row} testID={testID ?? "day-dots"}>
      {days.map((d, i) => (
        <View
          key={i}
          style={styles.col}
          accessible
          accessibilityLabel={`${d.label}, ${d.done ? "done" : "not done"}${d.today ? ", today" : ""}`}
          testID={`day-dot-${i}`}
        >
          <View
            testID={d.done ? "day-dot-on" : "day-dot-off"}
            style={[
              styles.dot,
              { width: size, height: size, borderRadius: size / 2 },
              d.done ? { backgroundColor: ink.ink } : { borderWidth: WIDGET.dots.ring, borderColor: ink.line },
            ]}
          >
            {d.done ? <Icon name="check" size={WIDGET.dots.check} strokeWidth={2.4} tone="onStrong" /> : null}
          </View>
          <Text
            style={[d.today ? TEXT.eyebrow : TEXT.caption, { color: d.today ? ink.ink : ink.ink3 }]}
            numberOfLines={1}
            testID={d.today ? "day-dot-today" : undefined}
          >
            {d.label}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", justifyContent: "space-between" },
  col: { alignItems: "center", gap: WIDGET.dots.labelGap },
  dot: { alignItems: "center", justifyContent: "center" },
});
