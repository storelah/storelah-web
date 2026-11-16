// Home's layout numbers (features/home/TopSheet.tsx), which dots show, and which card is at the top of a scrolled page.
// Pure numbers in pt, no React, so they are tested alone.
import type { ScrollAnchor } from "@/store/home";
import { HOME_TEXT } from "@/ui/tokens";

/** The logo sphere beside the app's name (`poc.html` .hrow .sphere). */
export const SPHERE = 30;

/**
 * Home's header and the first page's top (`poc.html` .hsheet, .hhead, .hpage): the head starts `belowStatusBar` under
 * the status bar, its first row as tall as the ‹ › buttons (and the apps page's pill), the date right under it on a
 * 22 pt line, so its capitals sit about 14 pt under the name's baseline (`poc.html` v70 .hhead .dt, the founder's of
 * 10 Nov). The same on every page, so nothing jumps as the pager moves.
 */
export const HOME_HEAD = {
  belowStatusBar: 4,
  padY: 6,
  gap: 0,
  arrow: 38,
  date: HOME_TEXT.date.lineHeight,
  pageTop: 12,
};

/**
 * The first card's top on Home, under the status bar. An app page opened from Home puts its card at this height
 * (features/app/scroll-anchor.ts), where Home showed it.
 */
export const SHEET_GLANCE_TOP =
  HOME_HEAD.belowStatusBar + HOME_HEAD.padY * 2 + HOME_HEAD.arrow + HOME_HEAD.gap + HOME_HEAD.date + HOME_HEAD.pageTop;

/** The most dots in the row: more than this and they run into "Open ›". The prototype has three apps. */
export const MAX_DOTS = 9;

/** Which dots show: every one, or `max` of them with the selected app's as near the middle as it can be. */
export function dotWindow(count: number, index: number, max: number): { from: number; to: number } {
  if (count <= max) return { from: 0, to: count };
  const from = Math.max(0, Math.min(count - max, index - Math.floor(max / 2)));
  return { from, to: from + max };
}

/** A card's place in a page's scrolled content (onLayout, relative to that content). */
export type CardBox = { id: string; y: number; height: number };

/**
 * The card at the top of a page scrolled to `offset`: the first one whose box reaches past it, and how far into it
 * the offset is (0..1). Null when nothing is laid out yet.
 */
export function anchorAt(boxes: readonly CardBox[], offset: number): ScrollAnchor | null {
  const sorted = [...boxes].sort((a, b) => a.y - b.y);
  const at = sorted.find((b) => b.y + b.height > offset) ?? sorted.at(-1);
  if (!at) return null;
  const frac = at.height > 0 ? (offset - at.y) / at.height : 0;
  return { id: at.id, frac: Math.max(0, Math.min(1, frac)) };
}

/** Where a page scrolls to for `anchor`: its card's top plus the same share of it; null when the card is not there. */
export function offsetOf(boxes: readonly CardBox[], anchor: ScrollAnchor | undefined): number | null {
  if (!anchor) return null;
  const box = boxes.find((b) => b.id === anchor.id);
  return box ? box.y + anchor.frac * box.height : null;
}
