// Where a card's tap scrolls the page to: just under the bar, the native header's on an app, the page's own on a fixed one.
import { cardScrollY } from "@/features/app/scroll-anchor";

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
