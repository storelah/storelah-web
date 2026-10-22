import { Canvas, Circle, RadialGradient, vec } from "@shopify/react-native-skia";
import { StyleSheet, View } from "react-native";

import { ORB } from "@/ui/tokens";

/**
 * The capture orb's face without motion: a blue glass body, light gathering at the rim, a soft top highlight. The live
 * GlassOrb (bars, drift) replaces it when the dock lands (T40). It wears the dock's halo as the live one does.
 * Decorative: the button around it carries the label.
 */
export function StaticOrb({ size }: { size: number }) {
  const r = size / 2;
  return (
    <View pointerEvents="none" style={[styles.halo, { width: size, height: size, borderRadius: r }]}>
      <Canvas style={{ width: size, height: size }} pointerEvents="none">
        <Circle cx={r} cy={r} r={r}>
          <RadialGradient c={vec(r * 0.6, r * 1.5)} r={size} colors={[ORB.bodyLight, ORB.body]} />
        </Circle>
        <Circle cx={r} cy={r} r={r}>
          <RadialGradient c={vec(r, r)} r={r} colors={[ORB.edge, ORB.edgeGlow]} positions={[0.74, 1]} />
        </Circle>
        <Circle cx={r} cy={r * 0.36} r={r * 0.8}>
          <RadialGradient c={vec(r, r * 0.36)} r={r * 0.8} colors={[ORB.shine, ORB.shineClear]} />
        </Circle>
        <Circle cx={r} cy={r} r={r - 0.75} style="stroke" strokeWidth={1.5} color={ORB.rim} />
      </Canvas>
    </View>
  );
}

const styles = StyleSheet.create({
  halo: { boxShadow: ORB.halo },
});
