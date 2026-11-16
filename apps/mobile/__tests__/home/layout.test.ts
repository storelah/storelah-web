// Home's layout numbers.
import { anchorAt, dotWindow, HOME_HEAD, MAX_DOTS, offsetOf, SHEET_GLANCE_TOP } from "@/features/home/layout";

describe("SHEET_GLANCE_TOP", () => {
  it("is where the first card starts under the status bar: the header and the page's top", () => {
    // 4 under the bar, 6 + 38 + 22 + 6 for the header (the date right under the name's row, `poc.html` v70 .hhead .dt),
    // 12 for the page's top (`poc.html` .hsheet, .hhead, .hpage).
    expect(SHEET_GLANCE_TOP).toBe(88);
    expect(HOME_HEAD.gap).toBe(0);
    expect(HOME_HEAD.arrow).toBe(38);
  });
});

describe("dotWindow", () => {
  it("shows every dot while they fit", () => {
    expect(dotWindow(3, 1, MAX_DOTS)).toEqual({ from: 0, to: 3 });
    expect(dotWindow(MAX_DOTS, 8, MAX_DOTS)).toEqual({ from: 0, to: MAX_DOTS });
  });

  it("keeps the selected app's dot as near the middle as it can be, past that", () => {
    expect(dotWindow(20, 0, 9)).toEqual({ from: 0, to: 9 });
    expect(dotWindow(20, 10, 9)).toEqual({ from: 6, to: 15 });
    expect(dotWindow(20, 19, 9)).toEqual({ from: 11, to: 20 });
  });
});

describe("scroll anchors", () => {
  const boxes = [
    { id: "b", y: 106, height: 184 },
    { id: "a", y: 0, height: 98 },
    { id: "c", y: 298, height: 120 },
  ];

  it("names the card at the top of the scrolled glance and how far into it", () => {
    expect(anchorAt(boxes, 0)).toEqual({ id: "a", frac: 0 });
    expect(anchorAt(boxes, 198)).toEqual({ id: "b", frac: 0.5 });
    // In the gap between two cards: the next one, at its top.
    expect(anchorAt(boxes, 100)).toEqual({ id: "b", frac: 0 });
    expect(anchorAt([], 40)).toBeNull();
  });

  it("scrolls back to the same share of the same card", () => {
    expect(offsetOf(boxes, { id: "b", frac: 0.5 })).toBe(198);
    expect(offsetOf(boxes, { id: "gone", frac: 0.5 })).toBeNull();
    expect(offsetOf(boxes, undefined)).toBeNull();
  });
});
