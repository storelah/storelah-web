import { render } from "@testing-library/react-native";
import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";

import { EmptyArt, type ArtKind } from "../../src/ui/EmptyArt";

type Origin = string | (string | number)[];
/** React Native's own reading of a `transformOrigin`, the step jest never runs (the module ships no types). */
const processTransformOrigin = jest.requireActual<{ default: (o: Origin) => (string | number)[] }>(
  "react-native/Libraries/StyleSheet/processTransformOrigin",
).default;

const KINDS: ArtKind[] = ["add", "done", "calendar"];

/** Every turning point a picture's layers use, as their styles hold it. */
function originsOf(kind: ArtKind) {
  const { UNSAFE_root } = render(<EmptyArt kind={kind} width={120} />);
  return UNSAFE_root.findAll((n) => typeof n.type === "string" && n.props.style != null)
    .map((n) => StyleSheet.flatten(n.props.style as StyleProp<ViewStyle>)?.transformOrigin)
    .filter((o) => o != null);
}

describe("EmptyArt", () => {
  // Jest never runs React Native's style processing, so a turning point it can't read (a decimal "x% y%" string, read
  // as three values) passed every test and threw on the simulator. Run each one through it here.
  it.each(KINDS)("the %s picture's turning points all read as x, y and z, inside the picture", (kind) => {
    const origins = originsOf(kind);
    expect(origins.length).toBeGreaterThan(0);
    for (const o of origins) {
      const [x, y, z] = processTransformOrigin(o as Origin);
      expect(z).toBe(0);
      for (const v of [x, y]) {
        expect(typeof v === "string" && v.endsWith("%")).toBe(true);
        const n = parseFloat(v as string);
        expect(n).toBeGreaterThanOrEqual(0);
        expect(n).toBeLessThanOrEqual(100);
      }
    }
  });
});
