// A list section's head on an app page: "Today (3)", with the count in red where it is bad news ("Overdue (1)").
import { Text } from "@/ui/Text";
import { TEXT, useInk } from "@/ui/tokens";

export function SectionHeader({ label, count, countTone = "ink2" }: { label: string; count?: number; countTone?: "bad" | "ink2" }) {
  const ink = useInk();
  return (
    <Text tone="ink2" style={TEXT.label} accessibilityRole="header" testID="section-header">
      {label}
      {count != null ? (
        <Text tabular style={[TEXT.label, { color: countTone === "bad" ? ink.bad : ink.ink2 }]}>
          {` (${count})`}
        </Text>
      ) : null}
    </Text>
  );
}
