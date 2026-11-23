// Home's layout numbers (features/home/TopSheet.tsx), which dots show, and which card is at the top of a scrolled page.
// Pure numbers in pt, no React, so they are tested alone.
import type { ScrollAnchor } from "@/store/home";

/** The logo sphere beside the name on a template's small phone (features/templates/HomePreview.tsx). */
export const SPHERE = 30;

/**
 * Home's header and the first page's top (the Templates board's .hsheet, .hhead, .htop, .hpage): the head starts
 * `belowStatusBar` under the status bar, 4 in at its top and 6 at its foot; its one row is as tall as the 44 pt round
 * buttons, the title's 41 pt line 2 under their top (Notifications' row). No date under it. The same on every page, so
 * nothing jumps as the pager moves.
 */
export const HOME_HEAD = {
  belowStatusBar: 4,
  padTop: 4,
  padBottom: 6,
  arrow: 44,
  titleTop: 2,
  pageTop: 12,
};

/**
 * The wordmark on the apps page, where the name goes (`.site.wm`, round 43: 12% larger on the Large Title's baseline):
 * 29.39 pt tall, 4.26 under the top of the title's 41 pt line.
 */
export const WORDMARK = { height: 29.39, top: 4.26, line: 41 };

/**
 * The first card's top on Home, under the status bar. An app page opened from Home puts its card at this height
 * (features/app/scroll-anchor.ts), where Home showed it.
 */
export const SHEET_GLANCE_TOP =
  HOME_HEAD.belowStatusBar + HOME_HEAD.padTop + HOME_HEAD.arrow + HOME_HEAD.padBottom + HOME_HEAD.pageTop;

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
