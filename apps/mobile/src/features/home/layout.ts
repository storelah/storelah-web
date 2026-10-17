// Home's layout maths (features/home/HomeScreen.tsx): how tall the top sheet's glance is, how many rows the Today card
// below it has room for and how the band shares what they leave, and which glance card is at the top of a scrolled
// glance. Pure numbers in pt, no React, so
// they are tested alone.
import type { ScrollAnchor } from "@/store/home";

/** The most of the screen's height the top sheet takes: past it, its glance scrolls inside it. */
export const HOME_SHEET_CAP = 0.55;

/**
 * The glance's height: its content's, up to what the cap leaves once the sheet's own parts (`chrome`: the status bar,
 * the wordmark row, the date row and their spacing) are counted. Never below zero.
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
 * The Today card's room on the band (the screen under the sheet, down to the tab bar's top edge): what is left once the
 * switcher and the band's three gaps (sheet to switcher, switcher to card, card to bar) take their least. The card
 * lists the whole rows that fit in it; what its rows leave over is shared by the three gaps alike (HomeScreen's
 * spacers grow evenly).
 */
export function todayRoom(band: number, switcher: number, gap: number): number {
  return Math.max(0, band - switcher - 3 * gap);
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
