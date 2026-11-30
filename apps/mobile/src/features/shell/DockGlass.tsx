// The dock's material (board v92, rounds 70 and 71: React Bits' Glass Surface with a white frost of .6, softened 3 px):
// each piece reads as a white round button with a glass rim. React Native can't run the board's SVG refraction, so the
// rim comes from the system where it can draw one:
// - Liquid Glass (iOS 26 and later, ui/GlassSurface): the system's glass, its lensing the board's refraction, tinted
//   with the white frost so it reads white over text;
// - else on iOS, the system blur under the white frost;
// - under Reduce Transparency, and on Android: solid white.
// Over each, Glass Surface's own edge (DOCK.rim: a dark line and glow inside the rim), which is what reads as glass
// once the frost is white.
// Each piece is lifted by the component's three soft shadows (DOCK_SHADOW). Draws behind what the piece holds and takes
// no touches.
import { BlurView } from "expo-blur";
import { Platform, StyleSheet, View } from "react-native";

import { GlassSurface, LIQUID_GLASS } from "@/ui/GlassSurface";
import { DOCK, DOCK_SHADOW, useSchemed } from "@/ui/tokens";

import { useReduceTransparency } from "./useReduceTransparency";

/** Which material a piece is drawn in, by what the phone can draw and the person's Reduce Transparency. */
export function dockMaterial({
  liquid,
  ios,
  reduceTransparency,
}: {
  liquid: boolean;
  ios: boolean;
  reduceTransparency: boolean;
}): "liquid" | "blur" | "solid" {
  if (reduceTransparency) return "solid";
  if (liquid) return "liquid";
  return ios ? "blur" : "solid";
}

export function DockGlass({ radius, testID }: { radius: number; testID: string }) {
  const reduceTransparency = useReduceTransparency();
  const look = useSchemed(DOCK);
  const material = dockMaterial({ liquid: LIQUID_GLASS, ios: Platform.OS === "ios", reduceTransparency });
  const shape = { borderRadius: radius, borderCurve: "continuous" as const };
  return (
    <View
      pointerEvents="none"
      testID={testID}
      style={[
        StyleSheet.absoluteFill,
        shape,
        { boxShadow: DOCK_SHADOW },
        material === "solid" ? { backgroundColor: look.solid } : null,
      ]}
    >
      {material === "liquid" ? (
        <GlassSurface tint={look.frost} style={[StyleSheet.absoluteFill, shape]} testID={`${testID}-liquid`} />
      ) : null}
      {material === "blur" ? (
        <View style={[StyleSheet.absoluteFill, shape, styles.clip]}>
          <BlurView testID={`${testID}-blur`} intensity={40} tint={look.blur} style={StyleSheet.absoluteFill} />
          <View testID={`${testID}-frost`} style={[StyleSheet.absoluteFill, { backgroundColor: look.frost }]} />
        </View>
      ) : null}
      {/* Glass Surface's edge over every material: the white frost alone hides the system's rim. */}
      <View testID={`${testID}-rim`} style={[StyleSheet.absoluteFill, shape, { boxShadow: look.rim }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: "hidden" },
});
