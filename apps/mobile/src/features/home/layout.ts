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

/**
 * Home's shelf (the Templates board's v88, rounds 60 to 63: `.shelf`, `.poster`, `.tpl-tile`): posters 209 by 297 with a
 * 20 radius and 16 in, 12 apart in a sideways row with the page's 20 gutter (16 over it, 6 under), so the next always
 * peeks in (152 on a 393 pt screen); the Templates tile last, 163 wide.
 */
export const SHELF = {
  poster: 209,
  tile: 163,
  height: 297,
  radius: 20,
  pad: 16,
  gap: 12,
  gutter: 20,
  top: 16,
  bottom: 6,
};

/** Where each poster of `widths` starts in the shelf's row. */
export function shelfStarts(widths: readonly number[]): number[] {
  let x = SHELF.gutter;
  return widths.map((w) => {
    const at = x;
    x += w + SHELF.gap;
    return at;
  });
}

/** How far the shelf scrolls at most: its row, with both gutters, less the screen. */
export function shelfEnd(widths: readonly number[], viewport: number): number {
  const row = 2 * SHELF.gutter + widths.reduce((sum, w) => sum + w, 0) + SHELF.gap * Math.max(0, widths.length - 1);
  return Math.max(0, row - viewport);
}

/**
 * Where the shelf rests for each poster (`poc.html` shelfTo, `scroll-snap-align: center`): the poster in the middle of
 * the screen, held to the row's two ends, so the first rests at the gutter with the next peeking in.
 */
export function shelfOffsets(widths: readonly number[], viewport: number): number[] {
  const end = shelfEnd(widths, viewport);
  return shelfStarts(widths).map((x, i) => Math.max(0, Math.min(end, x + widths[i] / 2 - viewport / 2)));
}

/**
 * The poster the shelf's dots mark at scroll `offset` (`poc.html` shelfAt): the first at the row's start, the last at
 * its end, else the one nearest the middle of the screen.
 */
export function shelfAt(offset: number, widths: readonly number[], viewport: number): number {
  if (widths.length === 0 || offset <= 2) return 0;
  if (offset >= shelfEnd(widths, viewport) - 2) return widths.length - 1;
  const middle = offset + viewport / 2;
  const starts = shelfStarts(widths);
  let at = 0;
  let best = Infinity;
  starts.forEach((x, i) => {
    const d = Math.abs(x + widths[i] / 2 - middle);
    if (d < best) {
      best = d;
      at = i;
    }
  });
  return at;
}
