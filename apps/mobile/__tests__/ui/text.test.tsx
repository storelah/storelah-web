import { render, screen } from "@testing-library/react-native";

import { Text, type TextVariant } from "../../src/ui/Text";

const VARIANTS: TextVariant[] = ["title", "heading", "body", "label", "caption", "mono"];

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
});
