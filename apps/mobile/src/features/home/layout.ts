// Home's layout maths (features/home/HomeScreen.tsx): how tall the top sheet is, how many rows the Today card below it
// has room for, and which glance card is at the top of a scrolled glance. Pure numbers in pt, no React, so they are
// tested alone.
import type { ScrollAnchor } from "@/store/home";
import { GLANCE, SPACE, TEXT } from "@/ui/tokens";

/** The top sheet's share of the screen's height: one fixed height, whatever the app. */
export const HOME_SHEET_SHARE = 0.55;

/** The top sheet's height (pt) on a screen this tall: the glance scrolls inside it when its cards are taller. */
export function sheetHeight(screen: number, share = HOME_SHEET_SHARE): number {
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
 * `belowSwitcher` under the row, and the card's foot stays `aboveOrb` over the top of the bar's orb. The two switcher
 * gaps read as one even 18 pt to the eye: the row is 44 pt round a 42 pt pill (1 pt over and under it), and the
 * card's heading draws its capitals about 5 pt into its 22 pt line, so 17 pt above and 12 pt below leave 18 pt from the
 * sheet's edge to the pill and 18 pt from the pill to the heading's letters.
 */
export const HOME_BAND = { aboveSwitcher: 17, belowSwitcher: 12, aboveOrb: SPACE.lg };

/** From the screen's foot to the top of the bar's orb: the bar's height, less the orb's inset in the pill. */
export function orbReach(barHeight: number, pill: number, orb: number): number {
  return barHeight - Math.max(0, (pill - orb) / 2);
}

/**
 * The Today card's room on the band: `band` is the screen under the sheet down to the orb's top;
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
