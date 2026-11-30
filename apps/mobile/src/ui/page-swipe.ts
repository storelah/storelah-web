// The app page's sideways swipe to the next app (features/app/PageSwipe.tsx), as something inside the page sees it.
// Whatever scrolls sideways by itself (a pager, Data's grid and its tabs) holds the page still while it has the touch
// (`poc.html` round 50 PG_SKIP): its own gesture blocks the page's, so a drag there moves it, never the page.
import { createContext, useContext, useMemo } from "react";
import { Gesture, type GestureType, type NativeGesture } from "react-native-gesture-handler";

/** The page's swipe, while a page that swipes is drawn round this; null elsewhere (Home, sheets, the template page). */
export const PageSwipeContext = createContext<GestureType | null>(null);

/** The page's swipe, for a gesture of its own that must win over it (`blocksExternalGesture`). */
export function usePageSwipe(): GestureType | null {
  return useContext(PageSwipeContext);
}

/**
 * A native gesture for a sideways scroll view on the page: wrapped round it (a `GestureDetector`), its drag holds the
 * page's swipe back. Undefined off a page that swipes.
 */
export function useNoPageSwipe(): NativeGesture | undefined {
  const page = usePageSwipe();
  return useMemo(() => (page ? Gesture.Native().blocksExternalGesture(page) : undefined), [page]);
}
