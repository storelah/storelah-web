// Home's layout maths (features/home/layout.ts): the sheet is one fixed share of the screen, the Today card lists whole
// rows only, and a scrolled glance is remembered by the card at its top.
import {
  anchorAt,
  BAND_MORE,
  BAND_MORE_MIN_ROWS,
  bandLayout,
  bandRows,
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
  sheetShare,
  todayRoom,
} from "@/features/home/layout";
import { DOCK_HEIGHT, dockBottom } from "@/features/shell/FloatingTabBar";
import { WIDGET } from "@/ui/tokens";

describe("SHEET_GLANCE_TOP", () => {
  it("is where the glance starts under the status bar: the date block and the step before the glance", () => {
    // 4 pt over the weekday's 36 pt line, the date's 22 pt line, then the sheet's 8 pt step.
    expect(SHEET_HEADER).toEqual({ padTop: 4, weekday: 36, date: 22 });
    expect(SHEET_HEADER_HEIGHT).toBe(62);
    expect(SHEET_GLANCE_TOP).toBe(70);
  });
});

describe("sheetHeight", () => {
  it("is one fixed share of the screen, whatever the glance holds: the larger share from 850 pt up", () => {
    expect(HOME_SHEET_SHARE).toEqual({ tall: 0.59, short: 0.55, from: 850 });
    expect(sheetShare(874)).toBe(0.59);
    expect(sheetShare(850)).toBe(0.59);
    expect(sheetShare(849)).toBe(0.55);
    expect(sheetShare(667)).toBe(0.55);
    expect(sheetHeight(874)).toBe(516);
    expect(sheetHeight(852)).toBe(503);
    expect(sheetHeight(812)).toBe(447);
    expect(sheetHeight(667)).toBe(367);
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
  // The band's room on a screen: under the sheet down to the dock's top (its height and its gap over the home
  // indicator), as HomeScreen measures it.
  const band = (screen: number, insetBottom: number) => screen - sheetHeight(screen) - (DOCK_HEIGHT + dockBottom(insetBottom));
  // Whole 47 pt band rows (EntryRow and TaskRow at size "band") under the card's 30 pt head, beside the 44 pt switcher.
  const rows = (screen: number, insetBottom: number) =>
    rowsThatFit(todayRoom(band(screen, insetBottom), 44) - 30, WIDGET.row.band, 1, 8);

  it("leaves the card the band down to the orb less the switcher and the fixed gaps (11, 12, 24)", () => {
    // 11 pt over the switcher's 44 pt row puts its 42 pt pill 12 pt under the sheet's edge.
    expect(HOME_BAND).toEqual({ aboveSwitcher: 11, belowSwitcher: 12, aboveOrb: 24 });
    // iPhone 18 Pro (874 pt, 34 pt home indicator): 874 − 516 sheet − 85 to the dock's top = 273 pt, less 44 + 11 +
    // 12 + 24 = 182 pt.
    expect(DOCK_HEIGHT + dockBottom(34)).toBe(85);
    expect(band(874, 34)).toBe(273);
    expect(todayRoom(band(874, 34), 44)).toBe(182);
  });

  it("fits fewer whole rows on a smaller screen, at least one, and is never negative", () => {
    expect(WIDGET.row.band).toBe(47);
    // 874 pt: 152 pt under the head, 3 rows. 852 pt (503 pt sheet): 143 pt, 3 rows.
    expect(rows(874, 34)).toBe(3);
    expect(rows(852, 34)).toBe(3);
    // 812 pt with the smaller share (447 pt sheet): 159 pt, still 3 (the larger share would leave 2).
    expect(rows(812, 34)).toBe(3);
    // 667 pt, no home indicator (the dock 12 pt over the edge), 367 pt sheet: 98 pt, 2 rows.
    expect(rows(667, 0)).toBe(2);
    expect(todayRoom(100, 36)).toBe(17);
    expect(todayRoom(40, 36)).toBe(0);
  });
});

describe("bandRows: the band's rows at rest, with or without the ↓ N more line", () => {
  const band = (screen: number, insetBottom: number) => screen - sheetHeight(screen) - (DOCK_HEIGHT + dockBottom(insetBottom));
  // The card's room as HomeScreen hands it (todayRoom plus the line's overlap), its head 30 pt, rows 47 pt.
  const room = (screen: number) => todayRoom(band(screen, 34), 44) + BAND_MORE.overlap;
  const rows = (screen: number, more: boolean) => bandRows(room(screen), 30, WIDGET.row.band, 8, more);
  const used = (screen: number) => 30 + rows(screen, true) * WIDGET.row.band + BAND_MORE.height;

  it("is one 14/20 line that may reach half the gap over the dock", () => {
    expect(BAND_MORE).toEqual({ height: 20, overlap: 12 });
  });

  it("without the line, fits exactly the rows that fit over the full gap", () => {
    for (const screen of [874, 852, 812]) expect(rows(screen, false)).toBe(rowsThatFit(room(screen) - 12 - 30, 47, 1, 8));
    expect(rows(874, false)).toBe(3);
    expect(rows(812, false)).toBe(3);
  });

  it("keeps 3 rows and the line on the 874 pt and 812 pt screens, clear of the dock", () => {
    // 874 pt: 182 + 12 = 194 pt of room, less the 30 pt head: 164 pt, 3 rows (141) and the line (20) in 161.
    // 812 pt: 159 + 12 = 171 pt under the head: 3 rows and the line in 161.
    expect(rows(874, true)).toBe(3);
    expect(rows(812, true)).toBe(3);
    // Rows and line stay inside the card's room: at least 12 pt over the dock's top is left.
    for (const screen of [874, 852, 812]) expect(used(screen)).toBeLessThanOrEqual(room(screen));
    expect(room(874) - used(874)).toBe(3);
    expect(room(812) - used(812)).toBe(10);
  });

  it("drops a row where the line would not fit beside 3 (852 pt)", () => {
    expect(rows(852, false)).toBe(3);
    expect(rows(852, true)).toBe(2);
  });
});

describe("bandLayout: the line shows only beside at least two rows", () => {
  const band = (screen: number, insetBottom: number) => screen - sheetHeight(screen) - (DOCK_HEIGHT + dockBottom(insetBottom));
  const layout = (screen: number, insetBottom: number, wantMore = true) =>
    bandLayout(todayRoom(band(screen, insetBottom), 44) + BAND_MORE.overlap, 30, WIDGET.row.band, 8, wantMore);

  it("keeps 3 rows and the line on 874 and 812 pt, 2 rows and the line on 852 pt", () => {
    expect(BAND_MORE_MIN_ROWS).toBe(2);
    expect(layout(874, 34)).toEqual({ rows: 3, more: true });
    expect(layout(852, 34)).toEqual({ rows: 2, more: true });
    expect(layout(812, 34)).toEqual({ rows: 3, more: true });
  });

  it("leaves the line out on 667 pt rather than drop to one row", () => {
    // 98 pt under the head: 2 rows; with the line only 90 pt, 1 row.
    expect(bandRows(todayRoom(band(667, 0), 44) + BAND_MORE.overlap, 30, WIDGET.row.band, 8, true)).toBe(1);
    expect(layout(667, 0)).toEqual({ rows: 2, more: false });
  });

  it("never shows the line when nothing is left out", () => {
    for (const screen of [874, 852, 812]) expect(layout(screen, 34, false).more).toBe(false);
    expect(layout(874, 34, false).rows).toBe(3);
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
    expect(drawerLift(503, 59)).toBe(444);
    expect(drawerLift(40, 59)).toBe(0);
  });

  it("gives the raised card the screen under the status bar, less the switcher and its gaps", () => {
    // 852 − 59 − 11 − 44 − 12.
    expect(openRoom(852, 59, 44)).toBe(726);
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
