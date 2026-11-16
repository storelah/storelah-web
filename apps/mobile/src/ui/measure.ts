// Where a view is on screen, for motion that starts from it or lands in it (the capture card's flight and its setting
// down in Home's list, the save moment's paper): measureInWindow as a promise, with its two "not on screen" answers.
import type { View } from "react-native";

import type { WindowRect } from "./Menu";

/** The longest a measurement is waited for: past it the view counts as not on screen. */
export const MEASURE_WAIT_MS = 120;

/** A view's box in window coordinates; null when it is not laid out (or gone), or gives no answer in time. */
export function measureInWindow(view: View | null): Promise<WindowRect | null> {
  return new Promise((resolve) => {
    if (!view) return resolve(null);
    const timer = setTimeout(() => resolve(null), MEASURE_WAIT_MS);
    view.measureInWindow((x, y, width, height) => {
      clearTimeout(timer);
      resolve(width > 0 && height > 0 ? { x, y, width, height } : null);
    });
  });
}
