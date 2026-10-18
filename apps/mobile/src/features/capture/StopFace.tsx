// The capture orb as a stop button (Home, while recording): a dark glass disc with a white rounded square, keeping the
// orb's blue rim and halo so it still reads as the same control. It fades in where the orb was; the dock swells it by
// ARMED_SCALE as it does the orb. Decorative: the button around it carries the label ("Stop and send").
import { Canvas, Circle, RadialGradient, RoundedRect, vec } from "@shopify/react-native-skia";
import { StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";

import { QUICK_FADE_IN } from "@/ui/motion";
import { HOME, ON_STRONG, ORB } from "@/ui/tokens";

/** The square's side and corner, as parts of the disc (20 and 5 of the design's 70). */
const SQUARE = 20 / 70;
const CORNER = 5 / 70;

export function StopFace({ size }: { size: number }) {
  const r = size / 2;
  const side = size * SQUARE;
  return (
    <Animated.View entering={QUICK_FADE_IN} style={[styles.halo, { width: size, height: size, borderRadius: r }]}>
      <View
        pointerEvents="none"
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        testID="dock-stop-face"
      >
        <Canvas style={{ width: size, height: size }} pointerEvents="none">
          <Circle cx={r} cy={r} r={r}>
            <RadialGradient c={vec(r, r)} r={r} colors={[HOME.raised, HOME.card]} />
          </Circle>
          <Circle cx={r} cy={r * 0.36} r={r * 0.8}>
            <RadialGradient c={vec(r, r * 0.36)} r={r * 0.8} colors={[HOME.stopShine, ORB.shineClear]} />
          </Circle>
          <Circle cx={r} cy={r} r={r - 0.75} style="stroke" strokeWidth={1.5} color={HOME.stopRim} />
          <RoundedRect
            x={r - side / 2}
            y={r - side / 2}
            width={side}
            height={side}
            r={size * CORNER}
            color={ON_STRONG}
          />
        </Canvas>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  halo: { boxShadow: ORB.halo },
});
