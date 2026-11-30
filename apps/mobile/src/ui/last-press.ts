// The last thing pressed and where it was on the screen (the Templates board's round 46b svTap): a row's preview card
// grows out of the row that was tapped, wherever the row is drawn. The house pressable notes its own rect as it commits
// a press (ui/Pressable.tsx: its laid-out size, placed by where the finger is on the screen and in the view); the card
// takes it once as it opens (ui/FloatCard.tsx). Plain data, no React.

/** A rect in the window, in pt. */
export type PressRect = { x: number; y: number; width: number; height: number };

/** A press this old is no longer what opened the card (`poc.html` svGrow: 600 ms). */
export const PRESS_FRESH_MS = 600;
/** A narrower thing than this is a button, not a row to grow from (`poc.html`: 40). */
export const PRESS_MIN_WIDTH = 40;

let last: { rect: PressRect; at: number } | null = null;

/** Notes a press at `rect`. */
export function notePress(rect: PressRect, at = Date.now()): void {
  last = { rect, at };
}

/** The rect of the press that just happened, once: null when there is none, it is stale, or it is too narrow. */
export function takePress(now = Date.now()): PressRect | null {
  const press = last;
  last = null;
  if (!press || now - press.at > PRESS_FRESH_MS || press.rect.width <= PRESS_MIN_WIDTH) return null;
  return press.rect;
}
