// `meter`: the thin bar, in the app's chart colour (`.lbar i`: `--c-spent`), whole and red once over (`poc.html` `.lbar`).
import { StyleSheet, View } from "react-native";

import { holds, valueOf } from "@storelah/shared/blocks/bind";

import { useLookInk, useTheme } from "@/ui/tokens";

import { useBound, type BlockProps } from "./bind";

export function MeterBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const t = useTheme();
  const spentFill = useLookInk().scale[1];
  const over = node.overIf !== undefined && holds(node.overIf, scope);
  const raw = valueOf(node.share, scope);
  const share = typeof raw === "number" ? Math.max(0, Math.min(1, raw)) : 0;
  return (
    <View
      style={[styles.track, { backgroundColor: t.ink.line }]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={over ? "Over today's limit" : `${Math.round(share * 100)}% of today's limit left`}
      testID={node.id}
    >
      <View
        style={[styles.fill, { backgroundColor: over ? t.over : spentFill, width: `${over ? 100 : share * 100}%` }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { marginTop: 10, height: 8, borderRadius: 4, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 4 },
});
