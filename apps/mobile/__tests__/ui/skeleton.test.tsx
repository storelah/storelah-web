import { render } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";

import { Icon, ICONS } from "../../src/ui/Icon";
import { Skeleton } from "../../src/ui/Skeleton";
import { COLORS, DARK_INK, DarkInkProvider } from "../../src/ui/tokens";

describe("Skeleton and Icon", () => {
  it("renders a skeleton hidden from assistive tech", () => {
    const { toJSON } = render(<Skeleton width={120} height={12} />);
    expect(toJSON()).toMatchObject({ props: { accessibilityElementsHidden: true } });
  });

  it("fills with the ink's surface2: the page's, or the dark band's", () => {
    const fill = (ui: ReactElement) => {
      const json = render(ui).toJSON();
      if (!json || Array.isArray(json)) throw new Error("expected one view");
      return StyleSheet.flatten(json.props.style as StyleProp<ViewStyle>)?.backgroundColor;
    };
    expect(fill(<Skeleton />)).toBe(COLORS.surface2);
    expect(
      fill(
        <DarkInkProvider>
          <Skeleton />
        </DarkInkProvider>,
      ),
    ).toBe(DARK_INK.surface2);
  });

  it("every icon name resolves to an icon", () => {
    for (const [name, icon] of Object.entries(ICONS)) {
      expect(Array.isArray(icon)).toBe(true);
      render(<Icon name={name as keyof typeof ICONS} />);
    }
  });
});
