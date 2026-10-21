// Home's layout maths (features/home/HomeScreen.tsx): how tall the top sheet is, how many rows the Today card below it
// has room for, and which glance card is at the top of a scrolled glance. Pure numbers in pt, no React, so they are
// tested alone.
import type { ScrollAnchor } from "@/store/home";
import { GLANCE, GLANCE_TEXT, SPACE, TEXT } from "@/ui/tokens";

/**
 * The top sheet's share of the screen's height, one fixed height whatever the app: on a tall screen (`from` pt and up,
 * the 6.1" Pro class) enough for a template's two cards (the mock's sheet is about 510 pt of 852); on a shorter one
 * the smaller share, so the band under it keeps its rows (an 812 pt screen three, a 667 pt one two). The "↓ N more"
 * line under them never takes one of those two (bandLayout): an 874 or 812 pt screen keeps three rows beside it, an
 * 852 pt one two, and a 667 pt one leaves the line out.
 */
export const HOME_SHEET_SHARE = { tall: 0.59, short: 0.55, from: 850 } as const;

/** The sheet's share on a screen this tall (pt). */
export function sheetShare(screen: number): number {
  return screen >= HOME_SHEET_SHARE.from ? HOME_SHEET_SHARE.tall : HOME_SHEET_SHARE.short;
}

/** The top sheet's height (pt) on a screen this tall: the glance scrolls inside it when its cards are taller. */
export function sheetHeight(screen: number, share = sheetShare(screen)): number {
  return Math.round(screen * share);
}

/**
 * The sheet's header (TopSheet): a small step under the status bar, the weekday on the display role's line and the date
 * on the body's line under it. The wordmark beside them is centred on the weekday's line, inside the same height.
 */
export const SHEET_HEADER = { padTop: SPACE.xs, weekday: TEXT.display.lineHeight, date: TEXT.body.lineHeight };

/** The header's height at the default text size (the sheet lays it out at least this tall). */
export const SHEET_HEADER_HEIGHT = SHEET_HEADER.padTop + SHEET_HEADER.weekday + SHEET_HEADER.date;

/**
 * The glance's top on Home, under the status bar: the header and the one step (GLANCE.stack) before the glance. An
 * app page opened from the sheet puts its card at this height (features/app/scroll-anchor.ts), where the sheet showed it.
 */
export const SHEET_GLANCE_TOP = SHEET_HEADER_HEIGHT + GLANCE.stack;

/** The glance's content is taller than the sheet lets it be: it scrolls. */
export function glanceScrolls(content: number, shown: number): boolean {
  return content - shown > 0.5;
}

/**
 * Whole rows that fit in `room` (pt) of `row` each, from `min` up to `max`: a row that would be cut in half is left
 * out, never clipped. With no row height known yet, `min`.
 */
export function rowsThatFit(room: number, row: number, min: number, max: number): number {
  if (!(row > 0)) return min;
  return Math.max(min, Math.min(max, Math.floor((room + 0.5) / row)));
}

/**
 * The band's spacing under the sheet: the switcher's row starts `aboveSwitcher` under the sheet's foot, the Today card
 * `belowSwitcher` under the row, and the card's foot stays `aboveOrb` over the dock's top (its raised orb). The row is 44 pt
 * round a 42 pt pill (1 pt over and under it), so 11 pt above leaves 12 pt from the sheet's edge to the pill, the room
 * the sheet keeps around "Open <app>" (GLANCE.around); 12 pt below leaves 13 pt from the pill to the card's head.
 */
export const HOME_BAND = { aboveSwitcher: GLANCE.around - 1, belowSwitcher: 12, aboveOrb: SPACE.lg };

/**
 * The quiet "↓ N more" line under the band's rows at rest (TodayCard): one 14/20 line, no padding of its own. It may
 * reach `overlap` into the gap over the dock (HOME_BAND.aboveOrb), which keeps the rest: HomeScreen hands the card that
 * much more room and its foot that much less, so rows alone still stop `aboveOrb` over the dock.
 */
export const BAND_MORE = { height: GLANCE_TEXT.line.lineHeight, overlap: HOME_BAND.aboveOrb / 2 } as const;

/**
 * Whole rows the Today card lists at rest in `room` (pt, the card's room: todayRoom plus BAND_MORE.overlap), less its
 * `head`, in rows `row` tall, up to `max`. Without the "more" line they stop BAND_MORE.overlap short of the room (the
 * full gap over the dock); with it, the rows and the line fill the room.
 */
export function bandRows(room: number, head: number, row: number, max: number, more: boolean): number {
  const space = more ? room - head - BAND_MORE.height : room - head - BAND_MORE.overlap;
  return rowsThatFit(space, row, 1, max);
}

/** The fewest rows the band keeps beside its "↓ N more" line: with fewer, the line gives way to the rows. */
export const BAND_MORE_MIN_ROWS = 2;

/**
 * The band at rest: its rows and whether the "↓ N more" line shows under them. `wantMore` says entries are left out at
 * the rows that fit without the line. The line shows only while at least BAND_MORE_MIN_ROWS rows still fit beside it;
 * otherwise it is left out and the rows keep their room (the head's "N ›" still opens the full list).
 */
export function bandLayout(
  room: number,
  head: number,
  row: number,
  max: number,
  wantMore: boolean,
): { rows: number; more: boolean } {
  const plain = bandRows(room, head, row, max, false);
  if (!wantMore) return { rows: plain, more: false };
  const withLine = bandRows(room, head, row, max, true);
  return withLine >= BAND_MORE_MIN_ROWS ? { rows: withLine, more: true } : { rows: plain, more: false };
}

/**
 * The Today card's room on the band: `band` is the screen under the sheet down to the dock's top (the bar's height);
 * the switcher's row and the band's fixed gaps take theirs, the card lists the whole rows that fit in what is left.
 */
export function todayRoom(band: number, switcher: number): number {
  const { aboveSwitcher, belowSwitcher, aboveOrb } = HOME_BAND;
  return Math.max(0, band - aboveSwitcher - switcher - belowSwitcher - aboveOrb);
}

/** A card's place in the glance's scrolled content (onLayout, relative to the glance's content). */
export type CardBox = { id: string; y: number; height: number };

/**
 * The card at the top of a glance scrolled to `offset`: the first one whose box reaches past it, and how far into it
 * the offset is (0..1). Null when nothing is laid out yet.
 */
export function anchorAt(boxes: readonly CardBox[], offset: number): ScrollAnchor | null {
  const sorted = [...boxes].sort((a, b) => a.y - b.y);
  const at = sorted.find((b) => b.y + b.height > offset) ?? sorted.at(-1);
  if (!at) return null;
  const frac = at.height > 0 ? (offset - at.y) / at.height : 0;
  return { id: at.id, frac: Math.max(0, Math.min(1, frac)) };
}

/** Where a glance scrolls to for `anchor`: its card's top plus the same share of it; null when the card is not there. */
export function offsetOf(boxes: readonly CardBox[], anchor: ScrollAnchor | undefined): number | null {
  if (!anchor) return null;
  const box = boxes.find((b) => b.id === anchor.id);
  return box ? box.y + anchor.frac * box.height : null;
}

/**
 * The band raised like a drawer (HomeScreen): a drag up on it lifts it over the sheet until its top meets the status
 * bar. `rise` runs 0 (resting under the sheet) to 1 (raised); the band moves `lift` pt for the whole of it.
 */
export function drawerLift(bandTop: number, statusBar: number): number {
  return Math.max(0, bandTop - statusBar);
}

/** The Today card's room with the band raised: the screen under the status bar, less the switcher's row and its gaps. */
export function openRoom(screen: number, statusBar: number, switcher: number): number {
  return Math.max(0, screen - statusBar - HOME_BAND.aboveSwitcher - switcher - HOME_BAND.belowSwitcher);
}

/** A flick at least this fast (pt/s) settles the band the way it was going, however little it moved. */
export const DRAWER_FLICK = 600;
/** How far a slower release still carries the band (s of its velocity) before the nearer end is picked. */
export const DRAWER_CARRY_S = 0.12;

/**
 * Where the band settles when the finger lifts at `rise`, moving at `velocityY` (pt/s, down positive) over a `lift`
 * pt travel: raised (1) or resting (0). A flick goes its way; otherwise the end nearer to where the release carries it.
 * A worklet: the band's pan calls it on the UI thread.
 */
export function drawerTarget(rise: number, velocityY: number, lift: number): 0 | 1 {
  "worklet";
  if (Math.abs(velocityY) >= DRAWER_FLICK) return velocityY < 0 ? 1 : 0;
  const aim = lift > 0 ? rise - (velocityY * DRAWER_CARRY_S) / lift : rise;
  return aim >= 0.5 ? 1 : 0;
}
