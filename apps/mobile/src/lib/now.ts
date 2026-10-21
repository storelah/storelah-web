// The app zone's wall clock as a hook, for what reads "now" while it is on screen (the due badges: Home's Today list,
// the upcoming card). It ticks on every minute's turn, so "40m left" turns to "2m ago" in red once the moment passes
// and a date-only "Today" rolls over at midnight; it reads again when the app comes back to the front and when the
// screen it is on is focused again, as timers do not run in the background.
import { NavigationContext } from "expo-router/react-navigation";
import { useContext, useEffect, useState } from "react";
import { AppState } from "react-native";

import { appNow } from "@storelah/shared/render/due";

const MINUTE = 60_000;

/** "YYYY-MM-DDTHH:MM" now in the app's zone (@storelah/shared/render/due appNow), kept current to the minute. */
export function useNow(): string {
  const [now, setNow] = useState(() => appNow());
  // Absent outside a navigator (a view drawn alone): then only the minute and the app's return refresh it.
  const navigation = useContext(NavigationContext);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      setNow(appNow());
      clearTimeout(timer);
      timer = setTimeout(tick, MINUTE - (Date.now() % MINUTE));
    };
    // Read again on mount too: the clock may have turned between the first render and this effect.
    tick();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") tick();
    });
    const offFocus = navigation?.addListener("focus", tick);
    return () => {
      clearTimeout(timer);
      sub.remove();
      offFocus?.();
    };
  }, [navigation]);

  return now;
}
