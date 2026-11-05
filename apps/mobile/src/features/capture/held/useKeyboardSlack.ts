// A form sheet that grows as the keyboard comes up. The scroll view moves a focused field clear of the keyboard while
// the sheet still rests at its lower detent; once the sheet has reached the top the field no longer needs all of that,
// and what's left keeps the question scrolled up under the grabber. So when the keyboard has settled, whatever the field
// doesn't need is given back.
import { useCallback, useEffect, useRef, type RefObject } from "react";
import { Keyboard, TextInput, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollView } from "react-native";

import { SPACE } from "@/ui/tokens";

/** Pass the result as the scroll view's `onScroll`, with a `scrollEventThrottle`. */
export function useKeyboardSlack(scroll: RefObject<ScrollView | null>) {
  const y = useRef(0);

  useEffect(() => {
    const sub = Keyboard.addListener("keyboardDidShow", (e) => {
      if (y.current <= 0) return;
      TextInput.State.currentlyFocusedInput()?.measureInWindow((_x, top, _width, height) => {
        const slack = e.endCoordinates.screenY - SPACE.lg - (top + height);
        if (slack > 0) scroll.current?.scrollTo({ y: Math.max(0, y.current - slack), animated: true });
      });
    });
    return () => sub.remove();
  }, [scroll]);

  return useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    y.current = e.nativeEvent.contentOffset.y;
  }, []);
}
