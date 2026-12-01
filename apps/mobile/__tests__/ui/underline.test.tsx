import { render, screen } from "@testing-library/react-native";
import { Platform, StyleSheet, Text } from "react-native";

import { textBaseline, Underline, underlineTop } from "../../src/ui/Underline";

const bar = () => StyleSheet.flatten(screen.getByTestId("bar").props.style);

describe("textBaseline (Geist: ascender 1.005, descender 0.295)", () => {
  it("on iOS sets the words on a line tighter than the font's own (1.3 × size) on its bottom", () => {
    expect(Platform.OS).toBe("ios");
    // 22/28: 28 is under 28.6, so the baseline is the descender above the line's bottom.
    expect(textBaseline(22, 28)).toBeCloseTo(28 - 0.295 * 22);
  });

  it("centres the words on a line at least the font's own, as CSS's half-leading does", () => {
    // 34/40 is under 44.2: bottom on iOS. 16/24 is over 20.8: centred.
    expect(textBaseline(16, 24)).toBeCloseTo(12 + 0.355 * 16);
    expect(textBaseline(34, 40)).toBeCloseTo(40 - 0.295 * 34);
  });
});

describe("Underline", () => {
  it("draws a bar of its thickness and colour the words' width, its top `offset` under their baseline", () => {
    render(
      <Underline fontSize={34} lineHeight={40} thickness={4} offset={6} color="#ffe629" scale={1} testID="bar">
        <Text>RM 22</Text>
      </Underline>,
    );
    expect(screen.getByText("RM 22")).toBeTruthy();
    expect(bar()).toMatchObject({
      position: "absolute",
      left: 0,
      right: 0,
      height: 4,
      backgroundColor: "#ffe629",
      top: textBaseline(34, 40) + 6,
    });
    expect(screen.getByTestId("bar").props.pointerEvents).toBe("none");
  });

  it("moves the bar down with the words under Dynamic Type; its thickness stays", () => {
    render(
      <Underline fontSize={15} lineHeight={20} thickness={2} offset={4} color="#000" scale={1.5} testID="bar">
        <Text>12</Text>
      </Underline>,
    );
    expect(bar().top).toBeCloseTo(underlineTop(15, 20, 4) * 1.5);
    expect(bar().height).toBe(2);
  });
});
