import { useDisplayPrefs } from "@/ui/display-prefs";

/** The iOS Reduce Transparency setting, kept live from the shared display settings store. Always false on Android. */
export const useReduceTransparency = (): boolean => useDisplayPrefs().reduceTransparency;
