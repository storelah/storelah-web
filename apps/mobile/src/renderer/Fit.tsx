// Lays its content out at `width` pt and, when its tile is narrower (a half-width bento tile on a phone), shrinks it
// as a whole (web Fit.tsx, CSS zoom): text, spacing and layout keep their proportions instead of wrapping or
// overflowing. Never enlarges. The scaled box takes the shrunk height, so the tile's height follows. Not for charts,
// which size themselves to their box.
import { useState, type ReactNode } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";

/** The scale a design `width` takes in a box `available` wide: 1 until the box is narrower. */
export function fitScale(available: number, width: number): number {
  if (available <= 0 || width <= 0) return 1;
  const s = Math.min(1, available / width);
  return s > 0.995 ? 1 : s;
}

export function Fit({ width, children }: { width: number; children: ReactNode }) {
  const [available, setAvailable] = useState(0);
  const [height, setHeight] = useState(0);
  const scale = fitScale(available, width);
  const onBox = (e: LayoutChangeEvent) => setAvailable(e.nativeEvent.layout.width);
  const onContent = (e: LayoutChangeEvent) => setHeight(e.nativeEvent.layout.height);

  // One tree whatever the scale, so the content keeps its state when its tile is measured or resized.
  const scaled = scale < 1;
  return (
    <View testID="fit" onLayout={onBox} style={[styles.grow, scaled ? { height: height * scale } : null]}>
      <View
        onLayout={scaled ? onContent : undefined}
        style={scaled ? [styles.scaled, { width, transform: [{ scale }] }] : styles.grow}
      >
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flexGrow: 1, minWidth: 0 },
  // Scaled from the top left, out of the flow, so its unscaled size never widens the tile.
  scaled: { position: "absolute", top: 0, left: 0, transformOrigin: "left top" },
});
