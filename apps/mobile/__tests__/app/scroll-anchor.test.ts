// Where a card's tap scrolls the page to: just under the bar, the native header's on an app, the page's own on a fixed one.
import { cardScrollY, pageOffset } from "@/features/app/scroll-anchor";

jest.mock("react-native-reanimated", () => ({ useReducedMotion: () => false }));

describe("a card brought under the bar", () => {
  it("on a fixed app sits 8 pt under its own bar, with no native header's inset counted", () => {
    // The page is padded by the bar's height, so the card's top in the content is 8 pt under the bar at this offset.
    expect(cardScrollY(500, 0, 62, true)).toBe(492);
  });

  it("on an app with the native header allows for the status bar and the header", () => {
    expect(cardScrollY(500, 0, 62, false)).toBe(500 - (62 + 54 + 8));
  });
});

describe("how far a page is scrolled", () => {
  it("on a fixed app counts the padding its own bar takes, so a card's foot lands clear of the floating bar", () => {
    // At rest the content starts under the 118 pt bar. Scrolled 231, its top is at -113 on screen.
    expect(pageOffset(118, 0, 118)).toBe(0);
    expect(pageOffset(-113, 0, 118)).toBe(231);
  });

  it("on an app with the native header is the scroll view's own offset, inset included", () => {
    expect(pageOffset(116, 0, 0)).toBe(-116);
    expect(pageOffset(-20, 0, 0)).toBe(20);
  });
});
