// How much of Home is on screen, 0..1, shared by Home and the floating bar. Home writes it on the UI thread from its own
// stack transition (features/home/HomeScreen.tsx): 1 while Home is in front, 0 under an app page, in between while one
// is pushed or popped (the back swipe's progress included). The bar cross-fades its ground with it, so it changes in
// step with the screens. The signed-in shell (app/(tabs)/_layout.tsx) holds the value; it starts at 0, as an app page
// opened cold (a deep link) has Home under it, never drawn.
import { createContext, useContext } from "react";
import { useSharedValue, type SharedValue } from "react-native-reanimated";

export const HomeShownContext = createContext<SharedValue<number> | null>(null);

/** The shell's value; outside the shell (Home drawn on its own), a value of the caller's own, starting at `initial`. */
export function useHomeShown(initial = 1): SharedValue<number> {
  const own = useSharedValue(initial);
  return useContext(HomeShownContext) ?? own;
}
