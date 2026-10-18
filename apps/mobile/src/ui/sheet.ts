// How a route is presented as a sheet (03-ARCHITECTURE.md "Sheets", 04-DESIGN-SYSTEM.md "Navigation and platform"): a
// native formSheet with at most three detents and the grabber on iOS only. Every sheet's route takes its options from
// here (the root stack's, and Build's preview and model list), so they all look and behave alike.
import { Platform } from "react-native";

import { haptic } from "./haptics";
import { COLORS } from "./tokens";

/** Where a sheet can rest, as fractions of the screen's height, smallest first: one to three detents. */
type SheetDetents = [number] | [number, number] | [number, number, number];

/** A route's options as a formSheet resting at `detents`; spread into its options to add the route's own. */
export const sheet = (detents: SheetDetents) =>
  ({
    presentation: "formSheet",
    // The native sheet slide, also under Reduce Motion, where the stack around it cross-fades (`useStackMotion`).
    animation: "default",
    sheetAllowedDetents: detents,
    sheetGrabberVisible: Platform.OS === "ios",
    sheetExpandsWhenScrolledToEdge: true,
    contentStyle: { backgroundColor: COLORS.bg },
  }) as const;

/** The detent each open sheet rests at, by route key. A sheet opens at its first detent. */
const resting = new Map<string, number>();

/**
 * A stack's `screenListeners`: a light tap when a sheet settles at another detent (04-DESIGN-SYSTEM.md "Haptics"), in
 * the frame it catches. Android reports the drag as it goes (`stable: false`) and the first settle on open; neither
 * taps, nor does settling back where it was.
 */
export function sheetDetentHaptics({ route }: { route: { key: string } }) {
  return {
    sheetDetentChange: (e: { data?: { index: number; stable: boolean } }) => {
      if (!e.data?.stable) return;
      const { index } = e.data;
      if ((resting.get(route.key) ?? 0) === index) return;
      resting.set(route.key, index);
      haptic.light();
    },
  };
}
