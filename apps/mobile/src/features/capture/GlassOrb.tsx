// The mic (docs/design/expenses-template/README.md "Floating bar", poc.html `.orb`): the logo's sphere under liquid
// glass, bent at the rim by a lens (./orbLens.ts), a soft line round the rim, a soft blue glow beneath, four bars in a
// soft blue-white. The bars follow `level` (0..1, the recorder's metering), and they are all that ever moves: a derived
// path on the UI thread, under the same filter, so nothing re-renders and the canvas only redraws while someone speaks.
//
// Drawn in the prototype's 56-point box and scaled to `size`. The bars are in the 100-unit box of its inline SVG.
// Decorative: the button around it carries the label.
import {
  BlurMask,
  Canvas,
  Circle,
  Group,
  LinearGradient,
  Path,
  Rect,
  Skia,
  SweepGradient,
  vec,
} from "@shopify/react-native-skia";
import { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { useDerivedValue, type SharedValue } from "react-native-reanimated";

import { LOGO_STOPS, ORB } from "@/ui/tokens";

import { ORB_BARS, ORB_BAR_W, orbBar } from "./meter";
import { LENS_BOX, lensPaint } from "./orbLens";

/** The sphere's gradient in LENS_BOX: the logo's, from its 1412-unit box (`viewBox="1951 -1321 1412 1412"`). */
const inBox = (x: number, y: number) => vec(((x - 1951) * LENS_BOX) / 1412, ((y + 1321) * LENS_BOX) / 1412);
const SPHERE_START = inBox(2300, -1400);
const SPHERE_END = inBox(2950, 160);
const SPHERE_COLORS = LOGO_STOPS.map(([, colour]) => colour);
const SPHERE_POSITIONS = LOGO_STOPS.map(([at]) => Number(at));

const BARS_SCALE = LENS_BOX / 100;
/** The bars' shadow (`drop-shadow(0 1px 1.2px)`): CSS's blur is twice the sigma Skia takes. In the bars' box. */
const BAR_SHADOW_Y = 1 / BARS_SCALE;
const BAR_SHADOW_SIGMA = 0.6 / BARS_SCALE;

/** The rim's line (`.orb::after`): it fades in over the mask's 0.7 points, so a stroke through the middle of that. */
const RIM_WIDTH = 1.05;
/** A sweep starts at three o'clock, a conic-gradient at twelve. */
const RIM_TURN = [{ rotate: -Math.PI / 2 }];

export function GlassOrb({ size, level }: { size: number; level: SharedValue<number> }) {
  const clip = useMemo(() => Skia.RRectXY(Skia.XYWHRect(0, 0, LENS_BOX, LENS_BOX), LENS_BOX / 2, LENS_BOX / 2), []);

  const bars = useDerivedValue(() => {
    const builder = Skia.PathBuilder.Make();
    const voice = level.get();
    for (let i = 0; i < ORB_BARS.length; i++) {
      const r = orbBar(i, voice);
      builder.addRRect(Skia.RRectXY(Skia.XYWHRect(r.x, r.y, r.width, r.height), ORB_BAR_W / 2, ORB_BAR_W / 2));
    }
    return builder.detach();
  });

  const centre = LENS_BOX / 2;
  return (
    <View
      style={[styles.glow, { width: size, height: size, borderRadius: size / 2 }]}
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      testID="glass-orb"
    >
      <Canvas style={{ width: size, height: size }} pointerEvents="none">
        <Group transform={[{ scale: size / LENS_BOX }]}>
          <Group clip={clip}>
            <Group layer={lensPaint() ?? undefined}>
              <Rect x={0} y={0} width={LENS_BOX} height={LENS_BOX}>
                <LinearGradient
                  start={SPHERE_START}
                  end={SPHERE_END}
                  colors={SPHERE_COLORS}
                  positions={SPHERE_POSITIONS}
                />
              </Rect>
              <Group transform={[{ scale: BARS_SCALE }]}>
                <Group transform={[{ translateY: BAR_SHADOW_Y }]}>
                  <Path path={bars} color={ORB.barShadow}>
                    <BlurMask blur={BAR_SHADOW_SIGMA} style="normal" />
                  </Path>
                </Group>
                <Path path={bars} color={ORB.bar} />
              </Group>
            </Group>
            <Circle cx={centre} cy={centre} r={centre - RIM_WIDTH / 2} style="stroke" strokeWidth={RIM_WIDTH}>
              <SweepGradient
                c={vec(centre, centre)}
                origin={vec(centre, centre)}
                transform={RIM_TURN}
                colors={[...ORB.rimLight]}
                positions={[...ORB.rimPositions]}
              />
            </Circle>
          </Group>
        </Group>
      </Canvas>
    </View>
  );
}

const styles = StyleSheet.create({
  glow: { boxShadow: ORB.halo },
});
