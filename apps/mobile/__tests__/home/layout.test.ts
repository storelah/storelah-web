// Home's layout maths (features/home/layout.ts): the sheet is one fixed share of the screen, the Today card lists whole
// rows only, and a scrolled glance is remembered by the card at its top.
import {
  anchorAt,
  DRAWER_FLICK,
  drawerLift,
  drawerTarget,
  openRoom,
  glanceScrolls,
  HOME_BAND,
  HOME_SHEET_SHARE,
  offsetOf,
  rowsThatFit,
  SHEET_GLANCE_TOP,
  SHEET_HEADER,
  SHEET_HEADER_HEIGHT,
  sheetHeight,
  todayRoom,
} from "@/features/home/layout";
import { COMPACT_ROW_HEIGHT } from "@/renderer/ListItem";

describe("SHEET_GLANCE_TOP", () => {
  it("is where the glance starts under the status bar: the date block and the step before the glance", () => {
    // 4 pt over the weekday's 36 pt line, the date's 22 pt line, then the sheet's 8 pt step.
    expect(SHEET_HEADER).toEqual({ padTop: 4, weekday: 36, date: 22 });
    expect(SHEET_HEADER_HEIGHT).toBe(62);
    expect(SHEET_GLANCE_TOP).toBe(70);
  });
});

describe("sheetHeight", () => {
  it("is one fixed share of the screen, whatever the glance holds", () => {
    expect(HOME_SHEET_SHARE).toBe(0.55);
    expect(sheetHeight(852)).toBe(469);
    expect(sheetHeight(874)).toBe(481);
  });

  it("scrolls the glance only when its cards are taller than its box", () => {
    expect(glanceScrolls(520, 272)).toBe(true);
    expect(glanceScrolls(272.4, 272)).toBe(false);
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
  it("leaves the card the band down to the orb less the switcher and the fixed gaps (11, 12, 24)", () => {
    // iPhone 18 Pro (874 pt): the dock's top 94 pt over the foot and a 470 pt sheet leave 310 pt.
    // 11 pt over the switcher's 44 pt row puts its 42 pt pill 12 pt under the sheet's edge.
    expect(HOME_BAND).toEqual({ aboveSwitcher: 11, belowSwitcher: 12, aboveOrb: 24 });
    expect(todayRoom(874 - 94 - 470, 36)).toBe(227);
  });

  it("fits fewer whole rows on a smaller screen, at least one, and is never negative", () => {
    // A 460 pt sheet and the 44 pt switcher: iPhone 18 Pro (874 pt) leaves the card 229 pt, an 812 pt screen 62 pt
    // less, so the 56 pt Today rows (COMPACT_ROW_HEIGHT, with or without a second line) under a 30 pt head drop from 3
    // to 2.
    const pro = rowsThatFit(todayRoom(874 - 94 - 460, 44) - 30, COMPACT_ROW_HEIGHT, 1, 8);
    const small = rowsThatFit(todayRoom(812 - 94 - 460, 44) - 30, COMPACT_ROW_HEIGHT, 1, 8);
    expect(COMPACT_ROW_HEIGHT).toBe(56);
    expect(pro).toBe(3);
    expect(small).toBe(2);
    expect(todayRoom(100, 36)).toBe(17);
    expect(todayRoom(40, 36)).toBe(0);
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

describe("the band's drawer", () => {
  it("travels from its resting top to just under the status bar", () => {
    expect(drawerLift(469, 59)).toBe(410);
    expect(drawerLift(40, 59)).toBe(0);
  });

  it("gives the raised card the screen under the status bar, less the switcher and its gaps", () => {
    // 852 − 59 − 17 − 44 − 12.
    expect(openRoom(852, 59, 44)).toBe(720);
  });

  it("settles a flick the way it went, and a slower release at the nearer end of where it carries", () => {
    expect(drawerTarget(0.1, -DRAWER_FLICK, 400)).toBe(1);
    expect(drawerTarget(0.9, DRAWER_FLICK, 400)).toBe(0);
    expect(drawerTarget(0.6, 0, 400)).toBe(1);
    expect(drawerTarget(0.4, 0, 400)).toBe(0);
    // 0.4 up, moving up at 500 pt/s: carried 0.15 further, past half.
    expect(drawerTarget(0.4, -500, 400)).toBe(1);
    expect(drawerTarget(0.6, 500, 400)).toBe(0);
  });
});
