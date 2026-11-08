// A list section's head on an app page: "Today (3)", with the count in red where it is bad news ("Overdue (1)"). It
// keeps its own room: a step above it (on top of the page's gap between its parts) and a small one to its rows.
import { StyleSheet } from "react-native";

import { Text } from "@/ui/Text";
import { TEXT, useInk, WIDGET } from "@/ui/tokens";

export function SectionHeader({
  label,
  count,
  countTone = "ink2",
}: {
  label: string;
  count?: number;
  countTone?: "bad" | "ink2";
}) {
  const ink = useInk();
  return (
    <Text tone="ink2" style={[TEXT.label, styles.head]} accessibilityRole="header" testID="section-header">
      {label}
      {count != null ? (
        <Text tabular style={[TEXT.label, { color: countTone === "bad" ? ink.bad : ink.ink2 }]}>
          {` (${count})`}
        </Text>
      ) : null}
    </Text>
  );
}

const styles = StyleSheet.create({ head: { marginTop: WIDGET.section.above, marginBottom: WIDGET.section.below } });
