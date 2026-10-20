// Home's layout maths (features/home/layout.ts): the sheet's glance grows with its content up to the cap, the Today
// card lists whole rows only, and a scrolled glance is remembered by the card at its top.
import {
  anchorAt,
  glanceHeight,
  glanceScrolls,
  HOME_BAND,
  HOME_SHEET_CAP,
  offsetOf,
  orbReach,
  rowsThatFit,
  sheetFill,
  sheetFloor,
  todayRoom,
} from "@/features/home/layout";
import { COMPACT_ROW_HEIGHT } from "@/renderer/ListItem";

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
  it("leaves the card the band down to the orb less the switcher and the fixed gaps (12, 12, 24)", () => {
    // iPhone 18 Pro (874 pt): a 98 pt bar puts the orb's top 94 pt over the foot; a 470 pt sheet leaves 310 pt.
    expect(orbReach(98, 64, 56)).toBe(94);
    expect(todayRoom(874 - 94 - 470, 36)).toBe(226);
  });

  it("fits fewer whole rows on a smaller screen, at least one, and is never negative", () => {
    // A 460 pt sheet and the 42 pt switcher: iPhone 18 Pro (874 pt) leaves the card 230 pt, iPhone 17e (844 pt) 30 pt
    // less, so the 56 pt Today rows (COMPACT_ROW_HEIGHT, with or without a second line) under a 50 pt head drop from 3
    // to 2.
    const pro = rowsThatFit(todayRoom(874 - 94 - 460, 42) - 50, COMPACT_ROW_HEIGHT, 1, 8);
    const small = rowsThatFit(todayRoom(844 - 94 - 460, 42) - 50, COMPACT_ROW_HEIGHT, 1, 8);
    expect(COMPACT_ROW_HEIGHT).toBe(56);
    expect(pro).toBe(3);
    expect(small).toBe(2);
    expect(todayRoom(100, 36)).toBe(16);
    expect(todayRoom(40, 36)).toBe(0);
  });
});

describe("sheetFloor and sheetFill", () => {
  it("grows the sheet so a short card ends 24 pt over the orb", () => {
    // 780 pt down to the orb, a 36 pt switcher and a 56 pt empty card: the sheet is held at 780 − 12 − 36 − 12 − 56 − 24.
    expect(sheetFloor(780, 36, 56)).toBe(640);
    expect(HOME_BAND).toEqual({ aboveSwitcher: 12, belowSwitcher: 12, aboveOrb: 24 });
    expect(sheetFloor(100, 36, 400)).toBe(0);
  });

  it("gives a capped glance the extra first, then the space above the date row", () => {
    // 874 pt screen, 175 pt chrome: the cap leaves the glance 305.7 pt.
    expect(sheetFill(200, 175, 874, 0)).toEqual({ glance: 200, spare: 0 });
    expect(sheetFill(200, 175, 874, 500)).toEqual({ glance: 200, spare: 125 });
    const capped = sheetFill(400, 175, 874, 520);
    expect(capped.glance).toBe(345);
    expect(capped.spare).toBe(0);
    const roomy = sheetFill(400, 175, 874, 700);
    expect(roomy).toEqual({ glance: 400, spare: 125 });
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
