import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

/** The iOS Reduce Transparency setting, kept live. Always false on Android (it has no such setting). */
export function useReduceTransparency(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceTransparencyEnabled()
      .then((on) => {
        if (live) setEnabled(on);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener("reduceTransparencyChanged", setEnabled);
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return enabled;
}
