// `stackedBar`: where a pay month's money went, as one bar (`poc.html` `.hbar`). A part with nothing in it isn't drawn.
import { StyleSheet, View } from "react-native";

import { formatValue, valueOf, type BindScope } from "@storelah/shared/blocks/bind";

import { useLookInk, useTheme } from "@/ui/tokens";

import { useBound, type BlockProps } from "./bind";
import { toneColor } from "./look";

type Part = { label: string; value: unknown; tone: string };

/** The parts with something in them, with their figures. */
export function barParts(parts: readonly Part[], scope: BindScope): { label: string; amount: number; tone: string }[] {
  return parts.flatMap(({ label, value: written, tone }) => {
    const raw = valueOf(written, scope);
    return typeof raw === "number" && raw > 0 ? [{ label, amount: raw, tone }] : [];
  });
}

export function StackedBarBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const look = useLookInk();
  const t = useTheme();
  const parts = barParts((node.parts ?? []) as Part[], scope);
  const label = parts.map((p) => `${p.label} ${formatValue(p.amount, "rm", scope.currency)}`).join(", ");
  return (
    <View style={styles.bar} accessible accessibilityRole="image" accessibilityLabel={label} testID={node.id}>
      {parts.map((p) => (
        <View
          key={p.label}
          style={[styles.part, { flexGrow: p.amount, backgroundColor: toneColor(p.tone, look, t) }]}
          testID={`${node.id}-${p.label}`}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", gap: 2, height: 40, marginTop: 8 },
  part: { flexBasis: 0, minWidth: 6, borderRadius: 8, borderCurve: "continuous" },
});
