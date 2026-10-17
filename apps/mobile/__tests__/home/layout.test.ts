// Home's layout maths (features/home/layout.ts): the sheet's glance grows with its content up to the cap, the Today
// card lists whole rows only, and a scrolled glance is remembered by the card at its top.
import {
  anchorAt,
  glanceHeight,
  glanceScrolls,
  HOME_SHEET_CAP,
  offsetOf,
  rowsThatFit,
  todayRoom,
} from "@/features/home/layout";

describe("glanceHeight", () => {
  it("follows the content below the cap, and stops at what the cap leaves above it", () => {
    // 874 pt screen, 160 pt of the sheet's own parts: the glance may be 874 × 0.55 − 160 = 320.7 pt.
    expect(glanceHeight(200, 160, 874)).toBe(200);
    expect(glanceHeight(520, 160, 874)).toBeCloseTo(874 * HOME_SHEET_CAP - 160);
    expect(glanceScrolls(520, glanceHeight(520, 160, 874))).toBe(true);
    expect(glanceScrolls(200, glanceHeight(200, 160, 874))).toBe(false);
  });

  it("is never negative, however large the type", () => {
    expect(glanceHeight(300, 900, 874)).toBe(0);
  });
});

describe("rowsThatFit", () => {
  it("counts whole rows only: a row that would be cut in half is left out", () => {
    expect(rowsThatFit(161, 46, 1, 8)).toBe(3);
    expect(rowsThatFit(184, 46, 1, 8)).toBe(4);
    // Half a pt short of a fourth row still fits it (layout rounding), a few pt short does not.
    expect(rowsThatFit(183.6, 46, 1, 8)).toBe(4);
    expect(rowsThatFit(180, 46, 1, 8)).toBe(3);
  });

  it("keeps between the floor and the most the card lists", () => {
    expect(rowsThatFit(10, 46, 1, 8)).toBe(1);
    expect(rowsThatFit(2000, 46, 1, 8)).toBe(8);
    expect(rowsThatFit(300, 0, 2, 8)).toBe(2);
  });
});

describe("todayRoom", () => {
  it("leaves the card the band less the switcher and the three least gaps", () => {
    // iPhone 18 Pro (874 pt): a 470 pt sheet over a 98 pt bar leaves 306 pt of band; 36 pt switcher, 3 × 16 gaps.
    expect(todayRoom(874 - 470 - 98, 36, 16)).toBe(222);
  });

  it("fits fewer whole rows on a smaller screen, at least one, and is never negative", () => {
    // iPhone 17e (844 pt): the same sheet leaves 30 pt less, so 46 pt rows under a 56 pt head and foot drop to 2.
    const pro = rowsThatFit(todayRoom(874 - 470 - 98, 36, 16) - 56, 46, 1, 8);
    const small = rowsThatFit(todayRoom(844 - 470 - 98, 36, 16) - 56, 46, 1, 8);
    expect(pro).toBe(3);
    expect(small).toBe(2);
    expect(todayRoom(100, 36, 16)).toBe(16);
    expect(todayRoom(40, 36, 16)).toBe(0);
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
