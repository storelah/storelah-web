// The capture orb's face on Home (the design's flat glass): the still blue body of StaticOrb, its cyan rim and soft top
// shine, the four white voice bars at rest and the orb's halo, without GlassOrb's moving light bands. Home is a quiet
// page with one bright thing on it; the bands stay on the other screens. While recording Home shows the stop button
// (StopFace) instead. Decorative: the button around it carries the label.
import { Canvas, Group, RoundedRect } from "@shopify/react-native-skia";
import { StyleSheet, View } from "react-native";

import { StaticOrb } from "@/features/shell/StaticOrb";
import { ORB } from "@/ui/tokens";

import { ORB_BARS, ORB_BAR_W } from "./meter";

export function HomeOrbFace({ size }: { size: number }) {
  return (
    <View
      style={[styles.halo, { width: size, height: size, borderRadius: size / 2 }]}
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      testID="home-orb-face"
    >
      <StaticOrb size={size} />
      <Canvas style={[StyleSheet.absoluteFill, { width: size, height: size }]} pointerEvents="none">
        <Group transform={[{ scale: size / 100 }]}>
          {ORB_BARS.map((b) => (
            <RoundedRect
              key={b.x}
              x={b.x}
              y={b.cy - b.h / 2}
              width={ORB_BAR_W}
              height={b.h}
              r={ORB_BAR_W / 2}
              color={ORB.bar}
            />
          ))}
        </Group>
      </Canvas>
    </View>
  );
}

const styles = StyleSheet.create({
  halo: { boxShadow: ORB.halo },
});
