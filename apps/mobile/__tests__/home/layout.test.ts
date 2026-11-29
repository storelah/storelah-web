// Home's layout numbers.
import {
  anchorAt,
  dotWindow,
  HOME_HEAD,
  MAX_DOTS,
  offsetOf,
  SHEET_GLANCE_TOP,
  SHELF,
  shelfAt,
  shelfEnd,
  shelfOffsets,
  shelfStarts,
} from "@/features/home/layout";

describe("SHEET_GLANCE_TOP", () => {
  it("is where the first card starts under the status bar: the header and the page's top", () => {
    // 4 under the bar, 4 + 44 + 6 for the header (no date line under it, round 44), 12 for the page's top (the board's
    // .hsheet, .hhead, .htop, .hpage).
    expect(SHEET_GLANCE_TOP).toBe(70);
    expect(HOME_HEAD.arrow).toBe(44);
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

describe("Home's shelf", () => {
  // Two posters and the Templates tile on an iPhone's 393 pt screen, as the board draws it.
  const widths = [SHELF.poster, SHELF.poster, SHELF.tile];
  const screen = 393;

  it("is the board's v88: 209 by 297 posters, radius 20, 12 apart, in the page's 20 gutter", () => {
    expect(SHELF).toMatchObject({ poster: 209, tile: 163, height: 297, radius: 20, pad: 16, gap: 12, gutter: 20 });
    expect(shelfStarts(widths)).toEqual([20, 241, 462]);
    // The next poster peeks 152 in at rest.
    expect(screen - shelfStarts(widths)[1]).toBe(152);
  });

  it("rests each poster in the middle of the screen, held to the row's two ends", () => {
    expect(shelfEnd(widths, screen)).toBe(252);
    expect(shelfOffsets(widths, screen)).toEqual([0, 149, 252]);
    // Only the Templates tile: nothing to scroll.
    expect(shelfOffsets([SHELF.tile], screen)).toEqual([0]);
  });

  it("marks the poster nearest the middle, the first and last at the ends", () => {
    expect(shelfAt(0, widths, screen)).toBe(0);
    expect(shelfAt(30, widths, screen)).toBe(0);
    expect(shelfAt(60, widths, screen)).toBe(1);
    expect(shelfAt(149, widths, screen)).toBe(1);
    expect(shelfAt(200, widths, screen)).toBe(1);
    expect(shelfAt(251, widths, screen)).toBe(2);
    expect(shelfAt(252, widths, screen)).toBe(2);
    expect(shelfAt(0, [], screen)).toBe(0);
  });
});
