// `meter`: the thin bar, in the chart blue, whole and red once over (`poc.html` `.lbar`).
import { StyleSheet, View } from "react-native";

import { holds, valueOf } from "@storelah/shared/blocks/bind";

import { COLORS } from "@/ui/tokens";

import { useBound, type BlockProps } from "./bind";

export function MeterBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const over = node.overIf !== undefined && holds(node.overIf, scope);
  const raw = valueOf(node.share, scope);
  const share = typeof raw === "number" ? Math.max(0, Math.min(1, raw)) : 0;
  return (
    <View
      style={styles.track}
      accessible
      accessibilityRole="image"
      accessibilityLabel={over ? "Over today's limit" : `${Math.round(share * 100)}% of today's limit left`}
      testID={node.id}
    >
      <View style={[styles.fill, over ? styles.over : null, { width: `${over ? 100 : share * 100}%` }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { marginTop: 10, height: 8, borderRadius: 4, backgroundColor: COLORS.line, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 4, backgroundColor: COLORS.b2 },
  over: { backgroundColor: COLORS.over },
});
