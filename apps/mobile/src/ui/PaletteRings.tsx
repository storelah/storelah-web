// An app's palette rippling in from the top-right corner of what holds it (`poc.html` v70: `.appcard`, `.dofirst`,
// `.tcard` and `.apage.app-hd .abar`, each a radial gradient "at 100% 0"): quarter rings, one per step, lightest at the
// corner. Drawn as circles centred on the corner, largest first, so each smaller one sits over the one before; the
// holder's own `overflow: "hidden"` and corner radius cut them to quarters. Takes no touches and isn't read out.
import { StyleSheet, View } from "react-native";

export function PaletteRings({
  colors,
  radii,
  at,
  testID,
}: {
  /** The rings' colours, outermost first (the largest radius first). */
  colors: readonly string[];
  /** Their radii in pt, largest first: `RINGS` in ui/tokens.ts. */
  radii: readonly number[];
  /** The rings' centre, in from the holder's top-right corner (a poster's: `POSTER_RINGS_AT`); the corner itself when left out. */
  at?: { right: number; top: number };
  testID?: string;
}) {
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={at ? [styles.corner, at] : styles.corner}
      testID={testID}
    >
      {radii.map((r, i) => (
        <View
          key={r}
          style={[
            styles.ring,
            { width: r * 2, height: r * 2, borderRadius: r, right: -r, top: -r, backgroundColor: colors[i] },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // A point at the holder's top-right corner, the rings' centre.
  corner: { position: "absolute", top: 0, right: 0, width: 0, height: 0, overflow: "visible" },
  ring: { position: "absolute" },
});
