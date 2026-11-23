import { render } from "@testing-library/react-native";
import { SvgXml } from "react-native-svg";

import { STICKER_IDS, stickerXml } from "@storelah/shared/brand/stickers";

import { Sticker } from "../../src/ui/Sticker";

/** The sticker is hidden from screen readers, so queries have to be told to look at hidden elements too. */
const HIDDEN = { includeHiddenElements: true };

describe("Sticker", () => {
  it.each(STICKER_IDS)("draws the %s sticker's markup at its size, every tone filled", (id) => {
    const { UNSAFE_getByType, getByTestId } = render(<Sticker id={id} size={40} testID="stk" />);
    const svg = UNSAFE_getByType(SvgXml);
    expect(svg.props.width).toBe(40);
    expect(svg.props.height).toBe(40);
    expect(svg.props.xml).toBe(stickerXml(id));
    expect(svg.props.xml).not.toMatch(/\{\d+\}/);
    expect(getByTestId("stk", HIDDEN).props.style).toEqual(expect.arrayContaining([{ width: 40, height: 40 }]));
  });

  it("is hidden from screen readers", () => {
    const { getByTestId } = render(<Sticker id="puzzle" testID="stk" />);
    const box = getByTestId("stk", HIDDEN);
    expect(box.props.accessible).toBe(false);
    expect(box.props.importantForAccessibility).toBe("no-hide-descendants");
    expect(box.props.accessibilityElementsHidden).toBe(true);
  });

  it("takes an app's tones over the scheme's", () => {
    const { UNSAFE_getByType } = render(<Sticker id="puzzle" tones={{ logoDeep: "#123456" }} />);
    expect(UNSAFE_getByType(SvgXml).props.xml).toMatch(/#123456/);
  });

  it("is 56 pt by default, the Settings tiles' size", () => {
    const { UNSAFE_getByType } = render(<Sticker id="jar" />);
    expect(UNSAFE_getByType(SvgXml).props.width).toBe(56);
  });
});
