// How a route is presented as a sheet (03-ARCHITECTURE.md "Sheets", 04-DESIGN-SYSTEM.md "Navigation and platform"): a
// native formSheet with at most three detents and the grabber on iOS only. Every sheet's route takes its options from
// here (the root stack's, and Build's preview and model list), so they all look and behave alike.
import { Platform } from "react-native";

import { COLORS } from "./tokens";

/** Where a sheet can rest, as fractions of the screen's height, smallest first: one to three detents. */
type SheetDetents = [number] | [number, number] | [number, number, number];

/** A route's options as a formSheet resting at `detents`; spread into its options to add the route's own. */
export const sheet = (detents: SheetDetents) =>
  ({
    presentation: "formSheet",
    sheetAllowedDetents: detents,
    sheetGrabberVisible: Platform.OS === "ios",
    sheetExpandsWhenScrolledToEdge: true,
    contentStyle: { backgroundColor: COLORS.bg },
  }) as const;
