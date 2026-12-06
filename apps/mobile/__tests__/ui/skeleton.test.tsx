import { act, render, screen } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";

import { Icon, ICONS } from "../../src/ui/Icon";
import { Skeleton } from "../../src/ui/Skeleton";
import { SkeletonPage } from "../../src/ui/SkeletonPage";
import { setAppearance } from "../../src/ui/appearance";
import { DARK_INK, DarkInkProvider, THEME, ThemeInkProvider } from "../../src/ui/tokens";

describe("Skeleton and Icon", () => {
  it("renders a skeleton hidden from assistive tech", () => {
    const { toJSON } = render(<Skeleton width={120} height={12} />);
    expect(toJSON()).toMatchObject({ props: { accessibilityElementsHidden: true } });
  });

  const fill = (ui: ReactElement) => {
    const json = render(ui).toJSON();
    if (!json || Array.isArray(json)) throw new Error("expected one view");
    return StyleSheet.flatten(json.props.style as StyleProp<ViewStyle>)?.backgroundColor;
  };

  afterEach(() => act(() => setAppearance("system")));

  it.each(["light", "dark"] as const)("fills with the %s scheme's skeleton grey on the page", (scheme) => {
    act(() => setAppearance(scheme));
    expect(
      fill(
        <ThemeInkProvider>
          <Skeleton />
        </ThemeInkProvider>,
      ),
    ).toBe(THEME[scheme].skeleton.fill);
  });

  it("fills with the ink's surface2 on a ground of its own (the dark band)", () => {
    expect(
      fill(
        <DarkInkProvider>
          <Skeleton />
        </DarkInkProvider>,
      ),
    ).toBe(DARK_INK.surface2);
  });

  it.each(["expenses", "todo", "data"] as const)("draws %s's page shape as one busy Loading (round 93)", (kind) => {
    render(<SkeletonPage kind={kind} testID="page-skeleton" />);
    const page = screen.getByTestId("page-skeleton");
    expect(page).toHaveProp("accessibilityLabel", "Loading");
    expect(page).toHaveProp("accessibilityState", { busy: true });
    // Only Expenses' Overview has Spending breakdown's ring.
    expect(screen.queryAllByTestId("skeleton-ring", { includeHiddenElements: true })).toHaveLength(
      kind === "expenses" ? 1 : 0,
    );
  });

  it.each(["light", "dark"] as const)("bands the page's ring in the %s scheme's skeleton grey", (scheme) => {
    act(() => setAppearance(scheme));
    render(
      <ThemeInkProvider>
        <SkeletonPage kind="expenses" />
      </ThemeInkProvider>,
    );
    const ring = StyleSheet.flatten(
      screen.getByTestId("skeleton-ring", { includeHiddenElements: true }).props.style as StyleProp<ViewStyle>,
    );
    expect(ring).toMatchObject({
      borderColor: THEME[scheme].skeleton.fill,
      backgroundColor: "transparent",
      borderWidth: 22,
    });
  });

  it("every icon name resolves to an icon", () => {
    for (const [name, icon] of Object.entries(ICONS)) {
      expect(Array.isArray(icon)).toBe(true);
      render(<Icon name={name as keyof typeof ICONS} />);
    }
  });
});
