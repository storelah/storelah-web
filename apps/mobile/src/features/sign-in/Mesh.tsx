// Sign in's brand mesh (Templates board v127 round 94, `.au-wel .mesh` and its `::after`): a deep-navy-to-cyan ground
// with two soft lights and a darker veil at the top, drawn with Skia behind the wordmark and the picture. The mesh keeps
// its own colours in both themes (the Expenses palette, not the brand blue).
import { Canvas, LinearGradient, RadialGradient, Rect, vec } from "@shopify/react-native-skia";
import { StyleSheet } from "react-native";

import { SIGN_IN } from "@/ui/tokens";

/** The board's CSS layers, bottom to top: the 120° ground, the cyan light low in the middle, the pale light top right. */
export const MESH = {
  ground: { angle: 120, colors: SIGN_IN.mesh.ground, positions: [0, 0.55, 1] },
  /** `radial-gradient(55% 60% at 60% 85%, #00b4d8, rgb(0 180 216 / 0) 70%)` */
  low: { rx: 0.55, ry: 0.6, cx: 0.6, cy: 0.85, colors: SIGN_IN.mesh.low, stop: 0.7 },
  /** `radial-gradient(60% 70% at 78% 30%, #90e0ef, rgb(144 224 239 / 0) 70%)` */
  high: { rx: 0.6, ry: 0.7, cx: 0.78, cy: 0.3, colors: SIGN_IN.mesh.high, stop: 0.7 },
  /** The veil over them (`::after`): `radial-gradient(90% 40% at 20% 0, rgb(3 4 94 / .55), rgb(3 4 94 / 0) 72%)` */
  veil: { rx: 0.9, ry: 0.4, cx: 0.2, cy: 0, colors: SIGN_IN.mesh.veil, stop: 0.72 },
} as const;

type Light = { rx: number; ry: number; cx: number; cy: number; colors: readonly string[]; stop: number };

/**
 * A CSS linear-gradient's line for `angle` degrees (0 points up, clockwise) across a w × h box: through the centre, as
 * long as the box's projection on that direction, so the first and last stops land on the corners.
 */
export function cssLinearLine(angle: number, w: number, h: number) {
  const a = (angle * Math.PI) / 180;
  const dx = Math.sin(a);
  const dy = -Math.cos(a);
  const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
  return { start: vec(w / 2 - dx * half, h / 2 - dy * half), end: vec(w / 2 + dx * half, h / 2 + dy * half) };
}

/** One elliptical CSS radial gradient (radii as shares of the box): a circle of the x radius, squeezed to the y one. */
function LightLayer({ light, width, height }: { light: Light; width: number; height: number }) {
  const c = vec(light.cx * width, light.cy * height);
  const rx = light.rx * width;
  const ry = light.ry * height;
  return (
    <Rect x={0} y={0} width={width} height={height}>
      <RadialGradient
        c={c}
        r={rx}
        origin={c}
        transform={[{ scaleY: ry / rx }]}
        colors={[...light.colors]}
        positions={[0, light.stop]}
      />
    </Rect>
  );
}

/** The mesh filling its parent (absolutely placed): `width` × `height` is the parent's size, from its onLayout. */
export function SignInMesh({ width, height }: { width: number; height: number }) {
  if (width <= 0 || height <= 0) return null;
  const { start, end } = cssLinearLine(MESH.ground.angle, width, height);
  return (
    <Canvas style={StyleSheet.absoluteFill} testID="sign-in-mesh">
      <Rect x={0} y={0} width={width} height={height}>
        <LinearGradient
          start={start}
          end={end}
          colors={[...MESH.ground.colors]}
          positions={[...MESH.ground.positions]}
        />
      </Rect>
      <LightLayer light={MESH.low} width={width} height={height} />
      <LightLayer light={MESH.high} width={width} height={height} />
      <LightLayer light={MESH.veil} width={width} height={height} />
    </Canvas>
  );
}
