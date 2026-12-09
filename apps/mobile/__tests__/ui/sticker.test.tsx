// A sticker (board round 60, `.stk.ph-stk`): Phosphor's line at 24 in the brand's ink, on a 44 disc of the brand's
// tint, in both schemes; hidden from screen readers.
import { act, render } from "@testing-library/react-native";
import { SvgXml } from "react-native-svg";

import { setAppearance } from "@/ui/appearance";
import { STICKERS, Sticker, stickerXml, type StickerId } from "@/ui/Sticker";
import { THEME, ThemeInkProvider } from "@/ui/tokens";

/** The sticker is hidden from screen readers, so queries have to be told to look at hidden elements too. */
const HIDDEN = { includeHiddenElements: true };
const IDS = Object.keys(STICKERS) as StickerId[];

const draw = (id: StickerId) =>
  render(
    <ThemeInkProvider>
      <Sticker id={id} testID="stk" />
    </ThemeInkProvider>,
  );

afterEach(() => act(() => setAppearance("system")));

describe("Sticker", () => {
  it.each(IDS)("draws the %s line at 24 in the brand's ink, every stroke and fill in it", (id) => {
    const { UNSAFE_getByType } = draw(id);
    const svg = UNSAFE_getByType(SvgXml);
    expect(svg.props.width).toBe(24);
    expect(svg.props.height).toBe(24);
    expect(svg.props.xml).toBe(stickerXml(id, THEME.light.brandInk));
    // Phosphor Regular's 16 on its 256 grid is the board's 1.5 at 24.
    expect(svg.props.xml).toMatch(/^<svg [^>]*viewBox="0 0 256 256" fill="#0084ff">/);
    expect(svg.props.xml).toContain('stroke-width="16"');
    expect(svg.props.xml).not.toContain("currentColor");
  });

  it("sits on a 44 disc of the brand's tint, the dark tint and ink in dark", () => {
    const { getByTestId, UNSAFE_getByType } = draw("jar");
    expect(getByTestId("stk", HIDDEN)).toHaveStyle({
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: "#e6f3ff",
    });
    act(() => setAppearance("dark"));
    expect(getByTestId("stk", HIDDEN)).toHaveStyle({ backgroundColor: "#0e2c4a" });
    expect(UNSAFE_getByType(SvgXml).props.xml).toBe(stickerXml("jar", "#5cb0ff"));
  });

  it("is hidden from screen readers", () => {
    const box = draw("puzzle").getByTestId("stk", HIDDEN);
    expect(box.props.accessible).toBe(false);
    expect(box.props.importantForAccessibility).toBe("no-hide-descendants");
    expect(box.props.accessibilityElementsHidden).toBe(true);
  });
});
