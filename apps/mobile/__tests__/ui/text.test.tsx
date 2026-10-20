import { render, screen } from "@testing-library/react-native";

import { GlassButton } from "../../src/ui/GlassButton";
import { CapTextScale, Text, TEXT_SCALE_CAP, type TextVariant } from "../../src/ui/Text";

import { TEXT } from "../../src/ui/tokens";

/** Every role of the type scale. */
const VARIANTS = Object.keys(TEXT) as TextVariant[];

describe("Text", () => {
  it("renders every variant", () => {
    const tree = render(
      <>
        {VARIANTS.map((v) => (
          <Text key={v} variant={v}>
            {v}
          </Text>
        ))}
        <Text tone="bad" tabular>
          42
        </Text>
      </>,
    );
    expect(tree.toJSON()).toMatchSnapshot();
  });

  it("announces titles as headers and keeps Dynamic Type on", () => {
    render(<Text variant="title">Apps</Text>);
    const title = screen.getByRole("header", { name: "Apps" });
    expect(title.props.allowFontScaling).toBe(true);
  });

  // Home at the largest accessibility sizes: its fixed-height parts (the 44 pt "Open", the date row, the Today rows)
  // were cut off because nothing held the text back. Inside CapTextScale it grows to TEXT_SCALE_CAP and no further.
  it("holds Dynamic Type to the cap inside CapTextScale, and only there", () => {
    render(
      <>
        <Text testID="free">Settings</Text>
        <CapTextScale>
          <Text testID="capped">Mon</Text>
          <Text testID="own" maxFontSizeMultiplier={1.3}>
            Build
          </Text>
        </CapTextScale>
      </>,
    );
    expect(TEXT_SCALE_CAP).toBe(2);
    expect(screen.getByTestId("free").props.maxFontSizeMultiplier).toBeUndefined();
    expect(screen.getByTestId("capped").props.maxFontSizeMultiplier).toBe(TEXT_SCALE_CAP);
    expect(screen.getByTestId("capped").props.allowFontScaling).toBe(true);
    expect(screen.getByTestId("own").props.maxFontSizeMultiplier).toBe(1.3);
  });

  it("caps a glass button's label, which sits in a fixed 44 pt height", () => {
    render(
      <GlassButton onPress={() => {}} accessibilityLabel="Open">
        <Text testID="label">Open</Text>
      </GlassButton>,
    );
    expect(screen.getByTestId("label").props.maxFontSizeMultiplier).toBe(TEXT_SCALE_CAP);
  });
});
