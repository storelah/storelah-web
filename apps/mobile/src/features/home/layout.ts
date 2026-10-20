// Home's layout maths (features/home/HomeScreen.tsx): how tall the top sheet's glance is, how many rows the Today card
// below it has room for, how much taller the sheet grows so a short card still ends just over the orb, and which
// glance card is at the top of a scrolled glance. Pure numbers in pt, no React, so
// they are tested alone.
import type { ScrollAnchor } from "@/store/home";
import { SPACE } from "@/ui/tokens";

/**
 * The most of the screen's height the top sheet's own content takes: past it, its glance scrolls inside it. The sheet
 * itself can be taller, when a short Today card leaves the band room (sheetFloor).
 */
export const HOME_SHEET_CAP = 0.55;

/**
 * The glance's height: its content's, up to what the cap leaves once the sheet's own parts (`chrome`: the status bar,
 * the wordmark and the date over the glance, "Open <app>" under it and their spacing) are counted. Never below zero.
 */
export function glanceHeight(content: number, chrome: number, screen: number, cap = HOME_SHEET_CAP): number {
  return Math.max(0, Math.min(content, screen * cap - chrome));
}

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
 * The band's spacing under the sheet (the design's): the switcher's row starts `aboveSwitcher` under the sheet's foot,
 * the Today card `belowSwitcher` under the row, and the card's foot stays `aboveOrb` over the top of the bar's orb.
 */
export const HOME_BAND = { aboveSwitcher: SPACE.sm + SPACE.xs, belowSwitcher: SPACE.sm + SPACE.xs, aboveOrb: SPACE.lg };

/** From the screen's foot to the top of the bar's orb: the bar's height, less the orb's inset in the pill. */
export function orbReach(barHeight: number, pill: number, orb: number): number {
  return barHeight - Math.max(0, (pill - orb) / 2);
}

/**
 * The Today card's room on the band: `band` is the screen under the sheet (at its own height) down to the orb's top;
 * the switcher's row and the band's fixed gaps take theirs, the card lists the whole rows that fit in what is left.
 */
export function todayRoom(band: number, switcher: number): number {
  const { aboveSwitcher, belowSwitcher, aboveOrb } = HOME_BAND;
  return Math.max(0, band - aboveSwitcher - switcher - belowSwitcher - aboveOrb);
}

/**
 * The least height of the sheet (pt) that keeps the Today card's foot `aboveOrb` over the orb: `reach` is the screen
 * down to the orb's top, less anything else on the band (the read-only notice). A short card grows the sheet; a card
 * that fills its room leaves it at its own height (the sheet takes the larger of the two).
 */
export function sheetFloor(reach: number, switcher: number, card: number): number {
  const { aboveSwitcher, belowSwitcher, aboveOrb } = HOME_BAND;
  return Math.max(0, reach - aboveSwitcher - switcher - belowSwitcher - card - aboveOrb);
}

/**
 * The sheet's glance and the space it opens above "Open <app>" when the sheet is held taller than its content
 * (`floor`, from sheetFloor): a capped glance takes the extra first (it scrolls less), what is left goes above "Open <app>".
 */
export function sheetFill(
  content: number,
  chrome: number,
  screen: number,
  floor: number,
  cap = HOME_SHEET_CAP,
): { glance: number; spare: number } {
  const glance = Math.max(glanceHeight(content, chrome, screen, cap), Math.min(content, floor - chrome));
  return { glance, spare: Math.max(0, floor - chrome - glance) };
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
